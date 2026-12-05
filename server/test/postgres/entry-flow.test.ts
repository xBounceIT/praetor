import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../app.ts';
import { authConfiguration, provisionAuthUser } from '../../auth/betterAuth.ts';
import { ensureBootstrapAdmin } from '../../db/bootstrapAdmin.ts';
import { db, withDbTransaction } from '../../db/drizzle.ts';
import pool from '../../db/index.ts';
import {
  auditLogs,
  authAccount,
  authBootstrap,
  authRateLimit,
  authSession,
  authUser,
  clients,
  projects,
  rolePermissions,
  roles,
  sales,
  tasks,
  timeEntries,
  userClients,
  userProjects,
  userRoles,
  users,
  userTasks,
} from '../../db/schema/index.ts';
import { getPostgresTestConfig } from '../helpers/postgresTestConfig.ts';

type EntryResponse = { id: string; version: number };
type EntryListResponse = { entries: EntryResponse[] };

const prefix = `qa-${randomUUID().slice(0, 8)}`;
const memberRole = `${prefix}-member`;
const reviewerRole = `${prefix}-reviewer`;
const ownerId = `${prefix}-owner`;
const reviewerId = `${prefix}-reviewer`;
const clientId = `${prefix}-client`;
const projectId = `${prefix}-project`;
const taskId = `${prefix}-task`;
const orderIds = [`${prefix}-order-zero`, `${prefix}-order-one`, `${prefix}-order-many`];
const password = 'Fixture password for disposable database only';
const adminEmail = 'admin@auth-contract.test';
const bootstrapEnv = { BOOTSTRAP_ADMIN_EMAIL: adminEmail, BOOTSTRAP_ADMIN_PASSWORD: password };
const privateProviderDefaults = {
  domain: 'auth-contract.test',
  protocol: 'oidc',
  issuer: 'http://127.0.0.1:38107',
  authorizationEndpoint: 'http://127.0.0.1:38107/authorize',
  tokenEndpoint: 'http://127.0.0.1:38107/token',
  jwksEndpoint: 'http://127.0.0.1:38107/jwks',
  clientId: 'fixture-client',
  clientSecret: 'synthetic-only',
};
const fixtureProvider = {
  ...privateProviderDefaults,
  id: 'auth-fixture',
  name: 'Local fixture',
  trustPrivateEndpoints: true,
};
const privateProvidersWithoutTrust = [
  { ...privateProviderDefaults, id: 'auth-default', name: 'Private fixture with default policy' },
  {
    ...privateProviderDefaults,
    id: 'auth-untrusted',
    name: 'Private fixture with trust disabled',
    trustPrivateEndpoints: false,
  },
];
const fixtureProviders = [fixtureProvider, ...privateProvidersWithoutTrust];
const loginEmail = (id: string) => `${id}@auth-contract.test`;
let bootstrapResults: boolean[] = [];

const entry = {
  date: '2026-06-16',
  clientId,
  clientName: 'Test client',
  projectId,
  projectName: 'Test project',
  task: 'Review documentation',
  duration: 2.5,
};

describe('Praetor HTTP API on a migrated PostgreSQL database', () => {
  let app: FastifyInstance | undefined;
  let fixtureReady = false;
  let origin: string;

  beforeAll(async () => {
    getPostgresTestConfig();
    process.env.BETTER_AUTH_SSO_PROVIDERS = JSON.stringify(fixtureProviders);
    await expect(ensureBootstrapAdmin({})).rejects.toThrow('required');
    await expect(ensureBootstrapAdmin({ BOOTSTRAP_ADMIN_EMAIL: adminEmail })).rejects.toThrow(
      'must both',
    );
    bootstrapResults = await Promise.all([
      ensureBootstrapAdmin(bootstrapEnv),
      ensureBootstrapAdmin(bootstrapEnv),
    ]);
    await withDbTransaction(async (tx) => {
      await tx.insert(roles).values([
        { id: memberRole, name: memberRole },
        { id: reviewerRole, name: reviewerRole },
      ]);
      await tx.insert(rolePermissions).values([
        { roleId: memberRole, permission: 'timesheets.tracker.view' },
        { roleId: memberRole, permission: 'notifications.view' },
        { roleId: memberRole, permission: 'timesheets.tracker.create' },
        { roleId: memberRole, permission: 'timesheets.tracker.update' },
        { roleId: memberRole, permission: 'accounting.clients_orders.view' },
        { roleId: memberRole, permission: 'projects.manage.view' },
        { roleId: memberRole, permission: 'projects.details.view' },
        { roleId: reviewerRole, permission: 'timesheets.tracker_all.view' },
        { roleId: reviewerRole, permission: 'administration.user_management.view' },
        { roleId: reviewerRole, permission: 'administration.user_management_all.view' },
        { roleId: reviewerRole, permission: 'reports.cost.view' },
        { roleId: reviewerRole, permission: 'accounting.clients_orders.view' },
        { roleId: reviewerRole, permission: 'projects.manage_all.view' },
      ]);
      await tx.insert(users).values([
        {
          id: ownerId,
          name: 'Test member',
          username: ownerId,
          role: memberRole,
          avatarInitials: 'TM',
          costPerHour: '50.00',
        },
        {
          id: reviewerId,
          name: 'Test reviewer',
          username: reviewerId,
          role: reviewerRole,
          avatarInitials: 'TR',
        },
      ]);
      await provisionAuthUser(
        { id: ownerId, name: 'Test member', email: loginEmail(ownerId), password },
        tx,
      );
      await provisionAuthUser(
        { id: reviewerId, name: 'Test reviewer', email: loginEmail(reviewerId), password },
        tx,
      );
      await tx.insert(userRoles).values([
        { userId: ownerId, roleId: memberRole },
        { userId: reviewerId, roleId: reviewerRole },
      ]);
      await tx.insert(clients).values({ id: clientId, name: entry.clientName });
      await tx.insert(projects).values({
        id: projectId,
        clientId,
        name: entry.projectName,
        status: 'in_corso',
      });
      await tx.insert(sales).values(
        orderIds.map((id) => ({
          id,
          clientId,
          clientName: entry.clientName,
          status: 'confirmed',
        })),
      );
      const assignedProjectId = `${prefix}-linked-assigned`;
      await tx.insert(projects).values([
        { id: `${prefix}-linked-one`, clientId, name: 'Unassigned project', orderId: orderIds[1] },
        { id: assignedProjectId, clientId, name: 'Assigned project', orderId: orderIds[2] },
        {
          id: `${prefix}-linked-archived`,
          clientId,
          name: 'Archived project',
          orderId: orderIds[2],
          isDisabled: true,
        },
      ]);
      await tx.insert(tasks).values({ id: taskId, projectId, name: entry.task });
      await tx.insert(userClients).values({ userId: ownerId, clientId });
      await tx.insert(userProjects).values([
        { userId: ownerId, projectId },
        { userId: ownerId, projectId: assignedProjectId },
        { userId: reviewerId, projectId: assignedProjectId },
      ]);
      await tx.insert(userTasks).values({ userId: ownerId, taskId });
    });
    fixtureReady = true;
    app = await buildApp();
    origin = await app.listen({ host: '127.0.0.1', port: 0 });
  });

  afterAll(async () => {
    try {
      app?.server.closeAllConnections();
      await app?.close();
      if (fixtureReady) {
        await db.transaction(async (tx) => {
          const fixtureUserIds = bootstrapResults.includes(true)
            ? [ownerId, reviewerId, 'u1']
            : [ownerId, reviewerId];
          await tx.delete(users).where(inArray(users.id, fixtureUserIds));
          if (bootstrapResults.includes(true)) await tx.delete(authBootstrap);

          await tx.delete(sales).where(inArray(sales.id, orderIds));
          await tx.delete(clients).where(eq(clients.id, clientId));
          await tx.delete(roles).where(inArray(roles.id, [memberRole, reviewerRole]));
        });
      }
    } finally {
      await pool.end();
    }
  });

  beforeEach(async () => {
    await db.delete(authRateLimit);
  });

  async function request<Body = unknown>(
    url: string,
    {
      method = 'GET',
      headers,
      payload,
    }: {
      method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
      headers?: Record<string, string>;
      payload?: object;
    } = {},
  ) {
    const response = await fetch(origin + url, {
      method,
      headers: {
        connection: 'close',
        origin: authConfiguration().origin,
        ...headers,
        ...(payload ? { 'content-type': 'application/json' } : {}),
      },
      body: payload ? JSON.stringify(payload) : undefined,
    });
    const cookies = response.headers.getSetCookie();
    const body = await response.text();
    return {
      status: response.status,
      body: (response.status === 204 ? body : JSON.parse(body)) as Body,
      cookies,
      headers: response.headers,
    };
  }

  const cookie = (cookies: string[]) => ({
    cookie: cookies.map((value) => value.split(';', 1)[0]).join('; '),
  });

  async function signIn(id: string) {
    const response = await request('/api/auth/sign-in/email', {
      method: 'POST',
      payload: { email: id === 'u1' ? adminEmail : loginEmail(id), password, rememberMe: false },
    });
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(response.headers.get('x-ratelimit-limit')).toBe('30');
    expect(response.body).not.toHaveProperty('token');
    expect(response.cookies.some((header) => header.includes('HttpOnly'))).toBe(true);
    return cookie(response.cookies);
  }

  test('bootstraps once across concurrent starters and never restores a role or credentials', async () => {
    expect(bootstrapResults.sort()).toEqual([false, true]);
    const [credential] = await db.select().from(authAccount).where(eq(authAccount.userId, 'u1'));
    expect(credential?.providerId).toBe('credential');
    expect(credential?.password).not.toBe(password);
    expect(await db.select().from(authBootstrap)).toHaveLength(1);

    await db.delete(userRoles).where(eq(userRoles.userId, 'u1'));
    try {
      expect(
        await ensureBootstrapAdmin({
          BOOTSTRAP_ADMIN_EMAIL: 'replacement@auth-contract.test',
          BOOTSTRAP_ADMIN_PASSWORD: 'Another isolated fixture password',
        }),
      ).toBe(false);
      expect(await ensureBootstrapAdmin({})).toBe(false);
      expect(await db.select().from(userRoles).where(eq(userRoles.userId, 'u1'))).toHaveLength(0);
      const [after] = await db.select().from(authAccount).where(eq(authAccount.userId, 'u1'));
      expect(after?.password).toBe(credential?.password);
      const [identity] = await db.select().from(authUser).where(eq(authUser.id, 'u1'));
      expect(identity?.email).toBe(adminEmail);
    } finally {
      await db.insert(userRoles).values({ userId: 'u1', roleId: 'admin' });
    }
  });

  test('boots, authenticates against stored credentials, and records the session', async () => {
    const health = await request('/api/health');
    expect(health.status).toBe(200);
    expect(health.body).toHaveProperty('status', 'ok');
    expect((await request('/api/auth/me')).status).toBe(401);
    const headers = await signIn(ownerId);
    const currentUser = await request('/api/auth/me', { headers });
    expect(currentUser.status).toBe(200);
    expect(currentUser.body).toMatchObject({ id: ownerId, role: memberRole });
    const [session] = await db.select().from(authSession).where(eq(authSession.userId, ownerId));
    expect(session.expiresAt.getTime() - session.createdAt.getTime()).toBeLessThanOrEqual(
      authConfiguration().sessionMaxSeconds * 1000,
    );
    const audit = await db.select().from(auditLogs).where(eq(auditLogs.userId, ownerId));
    expect(audit).toContainEqual(expect.objectContaining({ action: 'user.login' }));
  });

  test('lists direct project links per order according to project detail and assignment access', async () => {
    const path = '/api/clients-orders';
    expect((await request(path)).status).toBe(401);
    const countsByOrder = async (headers: { cookie: string }) => {
      const response = await request<{ id: string; linkedProjectCount: number }[]>(path, {
        headers,
      });
      expect(response.status).toBe(200);
      return orderIds.map(
        (orderId) => response.body.find((order) => order.id === orderId)?.linkedProjectCount,
      );
    };
    expect(await countsByOrder(await signIn(ownerId))).toEqual([0, 0, 1]);
    const reviewer = await signIn(reviewerId);
    expect(await countsByOrder(reviewer)).toEqual([0, 0, 0]);
    const permission = 'projects.details.view';
    await db.insert(rolePermissions).values({ roleId: reviewerRole, permission });
    try {
      expect(await countsByOrder(reviewer)).toEqual([0, 1, 2]);
    } finally {
      await db
        .delete(rolePermissions)
        .where(
          and(eq(rolePermissions.roleId, reviewerRole), eq(rolePermissions.permission, permission)),
        );
    }
  });

  test('persists duplicate-key entries, scopes reads, and protects cost reporting and writes', async () => {
    const member = await signIn(ownerId);
    const reviewer = await signIn(reviewerId);
    const url = '/api/entries';
    const created = await request<EntryResponse>(url, {
      method: 'POST',
      headers: member,
      payload: entry,
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const first = created.body;
    expect(first).toMatchObject({ userId: ownerId, taskId, duration: 2.5 });
    expect(first).not.toHaveProperty('hourlyCost');
    expect(first).not.toHaveProperty('cost');

    const second = await request<EntryResponse>(url, {
      method: 'POST',
      headers: member,
      payload: entry,
    });
    expect(second.status, JSON.stringify(second.body)).toBe(201);
    expect(second.body.id).not.toBe(first.id);

    const ownEntries = await request<EntryListResponse>(`${url}?userId=${ownerId}`, {
      headers: member,
    });
    expect(ownEntries.status).toBe(200);
    expect(ownEntries.body.entries).toHaveLength(2);
    expect(ownEntries.body.entries[0]).not.toHaveProperty('cost');

    const otherEntries = await request(`${url}?userId=${reviewerId}`, {
      headers: member,
    });
    expect(otherEntries.status).toBe(403);
    expect(otherEntries.body).toEqual({ error: 'Not authorized to view entries for this user' });

    const costReport = await request<EntryListResponse>(`${url}?userId=${ownerId}`, {
      headers: reviewer,
    });
    expect(costReport.status, JSON.stringify(costReport.body)).toBe(200);
    expect(costReport.body.entries).toHaveLength(2);
    expect(costReport.body.entries[0]).toMatchObject({ hourlyCost: 50, cost: 125 });

    const readOnlyWrite = await request(url, {
      method: 'POST',
      headers: reviewer,
      payload: entry,
    });
    expect(readOnlyWrite.status).toBe(403);
    const stored = await db.select().from(timeEntries).where(eq(timeEntries.projectId, projectId));
    expect(stored.map((item) => item.id).sort()).toEqual([first.id, second.body.id].sort());
  });
  test('returns assignment hours for the selected user and task, preserving zero and missing time', async () => {
    const reviewer = await signIn(reviewerId);
    const sharedTaskId = `${prefix}-shared`;
    const emptyTaskId = `${prefix}-empty`;
    const ownerEntryId = `${prefix}-owner-hours`;
    const placeholderId = `${prefix}-placeholder`;
    const zeroId = `${prefix}-zero`;
    const legacyId = `${prefix}-unlinked`;
    const rows = {
      clientId,
      clientName: entry.clientName,
      projectId,
      projectName: entry.projectName,
    };
    const assignmentUrl = (userId: string) =>
      `/api/users/${userId}/assignments?includeTaskDetails=true`;
    const directoryPermission = 'administration.user_management_all.view';
    await db.transaction(async (tx) => {
      await tx
        .insert(rolePermissions)
        .values({ roleId: memberRole, permission: directoryPermission });
      await tx.insert(tasks).values([
        { id: sharedTaskId, projectId, name: 'Shared task' },
        { id: emptyTaskId, projectId, name: 'No entries' },
      ]);
      await tx.insert(userTasks).values([
        { userId: ownerId, taskId: sharedTaskId },
        { userId: reviewerId, taskId: sharedTaskId },
        { userId: reviewerId, taskId: emptyTaskId, assignmentSource: 'top_manager_auto' },
      ]);
      await tx.insert(timeEntries).values([
        {
          ...rows,
          id: ownerEntryId,
          userId: ownerId,
          date: '2026-06-16',
          task: 'Old task name',
          taskId: sharedTaskId,
          duration: '5.25',
          hourlyCost: '45',
        },
        {
          ...rows,
          id: zeroId,
          userId: reviewerId,
          date: '2026-06-17',
          task: 'Shared task',
          taskId: sharedTaskId,
          duration: '0',
        },
        {
          ...rows,
          id: placeholderId,
          userId: reviewerId,
          date: '2026-06-20',
          task: 'Shared task',
          taskId: sharedTaskId,
          duration: '8',
          isPlaceholder: true,
        },
        {
          ...rows,
          id: legacyId,
          userId: reviewerId,
          date: '2026-06-19',
          task: 'Shared task',
          duration: '6',
        },
      ]);
    });
    try {
      const owner = await request(assignmentUrl(ownerId), { headers: reviewer });
      expect(owner.status).toBe(200);
      expect(owner.body).toMatchObject({
        taskDetails: expect.arrayContaining([
          {
            taskId: sharedTaskId,
            assignmentSource: 'manual',
            time: { loggedHours: 5.25, entryCount: 1, lastEntryDate: '2026-06-16' },
          },
        ]),
      });
      const own = await request(assignmentUrl(reviewerId), { headers: reviewer });
      expect(own.status).toBe(200);
      expect(own.body).toMatchObject({
        taskDetails: expect.arrayContaining([
          {
            taskId: sharedTaskId,
            assignmentSource: 'manual',
            time: { loggedHours: 0, entryCount: 1, lastEntryDate: '2026-06-17' },
          },
          { taskId: emptyTaskId, assignmentSource: 'top_manager_auto', time: null },
        ]),
      });
      const member = await signIn(ownerId);
      const masked = await request(assignmentUrl(reviewerId), { headers: member });
      expect(masked.status).toBe(200);
      expect(masked.body).toMatchObject({
        taskDetails: expect.arrayContaining([
          { taskId: sharedTaskId, assignmentSource: 'manual', time: null },
        ]),
      });
    } finally {
      await db.transaction(async (tx) => {
        await tx
          .delete(rolePermissions)
          .where(
            and(
              eq(rolePermissions.roleId, memberRole),
              eq(rolePermissions.permission, directoryPermission),
            ),
          );
        await tx
          .delete(timeEntries)
          .where(inArray(timeEntries.id, [ownerEntryId, zeroId, placeholderId, legacyId]));
        await tx.delete(tasks).where(inArray(tasks.id, [sharedTaskId, emptyTaskId]));
      });
    }
  });

  test('adds one task user without replacing assignments and invalidates a stale reciprocal edit', async () => {
    const activityId = `${prefix}-add-user`;
    const parentClientId = `${prefix}-add-client`;
    const parentProjectId = `${prefix}-add-project`;
    const addUser = (id: string) => `/api/tasks/${activityId}/users/${id}`;
    const usersUrl = `/api/tasks/${activityId}/users`;
    const ownerAssignments = `/api/users/${ownerId}/assignments`;
    const permissions = [
      'projects.assignments.view',
      'projects.assignments.update',
      'projects.tasks_all.view',
      'hr.employee_assignments.update',
    ];
    await db.transaction(async (tx) => {
      await tx.insert(clients).values({ id: parentClientId, name: 'Activity customer' });
      await tx.insert(projects).values({
        id: parentProjectId,
        clientId: parentClientId,
        name: 'Activity job',
      });
      await tx.insert(tasks).values({
        id: activityId,
        name: 'Add a task user',
        projectId: parentProjectId,
      });
      await tx.insert(userTasks).values({
        userId: reviewerId,
        taskId: activityId,
        assignmentSource: 'top_manager_auto',
      });
      await tx
        .insert(rolePermissions)
        .values([
          { roleId: memberRole, permission: 'projects.assignments.update' },
          ...permissions.map((permission) => ({ roleId: reviewerRole, permission })),
        ]);
    });

    try {
      const add = (id: string, headers?: { cookie: string }) =>
        request(addUser(id), { method: 'PUT', headers });
      expect((await add(ownerId)).status).toBe(401);
      expect((await add(ownerId, await signIn(ownerId))).status).toBe(403);

      const editor = await signIn(reviewerId);
      const before = await request<{ taskIds: string[] }>(ownerAssignments, { headers: editor });
      expect(before.body.taskIds).toEqual([taskId]);
      expect((await request(usersUrl, { headers: editor })).body).toEqual([reviewerId]);
      expect((await add('u1', editor)).status).toBe(400);
      const results = await Promise.all([add(ownerId, editor), add(ownerId, editor)]);
      expect(results.map(({ status }) => status)).toEqual([204, 204]);
      expect((await add(reviewerId, editor)).status).toBe(204);

      expect((await request<string[]>(usersUrl, { headers: editor })).body.sort()).toEqual(
        [reviewerId, ownerId].sort(),
      );
      const stored = await db.select().from(userTasks).where(eq(userTasks.taskId, activityId));
      expect(stored).toHaveLength(2);
      expect(stored).toContainEqual(
        expect.objectContaining({
          userId: reviewerId,
          taskId: activityId,
          assignmentSource: 'top_manager_auto',
        }),
      );
      const reciprocal = await request<{ taskIds: string[] }>(ownerAssignments, {
        headers: editor,
      });
      expect(reciprocal.body.taskIds.sort()).toEqual([taskId, activityId].sort());
      const catalogs = await request(`/api/users/${ownerId}/tracker-catalogs`, { headers: editor });
      expect(catalogs.status).toBe(200);
      expect(catalogs.body).toMatchObject({
        clients: expect.arrayContaining([
          expect.objectContaining({ id: parentClientId, name: 'Activity customer' }),
        ]),
        projects: expect.arrayContaining([
          expect.objectContaining({ id: parentProjectId, name: 'Activity job' }),
        ]),
      });
      expect(
        await db.select().from(userProjects).where(eq(userProjects.projectId, parentProjectId)),
      ).toHaveLength(0);

      const stale = await request(ownerAssignments, {
        method: 'POST',
        headers: editor,
        payload: {
          taskIds: [taskId],
          expectedAssignments: { taskIds: before.body.taskIds },
        },
      });
      expect(stale.status).toBe(409);
      expect(stale.body).toMatchObject({ errorCode: 'stale_assignments' });
    } finally {
      await db.transaction(async (tx) => {
        await tx.delete(clients).where(eq(clients.id, parentClientId));
        await tx
          .delete(rolePermissions)
          .where(
            and(
              eq(rolePermissions.roleId, reviewerRole),
              inArray(rolePermissions.permission, permissions),
            ),
          );
        await tx
          .delete(rolePermissions)
          .where(
            and(
              eq(rolePermissions.roleId, memberRole),
              eq(rolePermissions.permission, 'projects.assignments.update'),
            ),
          );
      });
    }
  });

  test('serializes competing assignment edits and retains the original association source', async () => {
    const first = `${prefix}-first-edit`;
    const second = `${prefix}-second-edit`;
    const editPermission = 'hr.employee_assignments.update';
    const url = `/api/users/${ownerId}/assignments`;
    await db.transaction(async (tx) => {
      await tx.insert(rolePermissions).values({ roleId: reviewerRole, permission: editPermission });
      await tx.insert(tasks).values([
        { id: first, projectId, name: 'First task edit' },
        { id: second, projectId, name: 'Second task edit' },
      ]);
      await tx
        .update(userTasks)
        .set({ assignmentSource: 'project_cascade' })
        .where(and(eq(userTasks.userId, ownerId), eq(userTasks.taskId, taskId)));
    });
    try {
      const headers = await signIn(reviewerId);
      const responses = await Promise.all(
        [first, second].map((id) =>
          request(url, {
            method: 'POST',
            headers,
            payload: { taskIds: [taskId, id], expectedAssignments: { taskIds: [taskId] } },
          }),
        ),
      );
      expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
      expect(responses.find(({ status }) => status === 409)?.body).toMatchObject({
        errorCode: 'stale_assignments',
      });
      const winningId = responses[0].status === 200 ? first : second;
      const saved = await request<{
        taskIds: string[];
        taskDetails: { taskId: string; assignmentSource: string }[];
      }>(`${url}?includeTaskDetails=true`, { headers });
      expect(saved.body.taskIds.toSorted()).toEqual([taskId, winningId].toSorted());
      expect(
        Object.fromEntries(
          saved.body.taskDetails.map((detail) => [detail.taskId, detail.assignmentSource]),
        ),
      ).toEqual({
        [taskId]: 'project_cascade',
        [winningId]: 'manual',
      });
    } finally {
      await db.transaction(async (tx) => {
        await tx
          .delete(rolePermissions)
          .where(
            and(
              eq(rolePermissions.roleId, reviewerRole),
              eq(rolePermissions.permission, editPermission),
            ),
          );
        await tx.delete(tasks).where(inArray(tasks.id, [first, second]));
        await tx
          .update(userTasks)
          .set({ assignmentSource: 'manual' })
          .where(and(eq(userTasks.userId, ownerId), eq(userTasks.taskId, taskId)));
      });
    }
  });

  test('rejects a stale edit and keeps the last committed entry version', async () => {
    const headers = await signIn(ownerId);
    const created = await request<EntryResponse>('/api/entries', {
      method: 'POST',
      headers,
      payload: { ...entry, date: '2026-06-17' },
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const { id, version } = created.body;
    const url = `/api/entries/${id}`;
    const updated = await request(url, {
      method: 'PUT',
      headers,
      payload: { duration: 3.5, version },
    });
    expect(updated.status, JSON.stringify(updated.body)).toBe(200);
    expect(updated.body).toMatchObject({ id, duration: 3.5, version: version + 1 });
    const stale = await request(url, {
      method: 'PUT',
      headers,
      payload: { duration: 1, version },
    });
    expect(stale.status, JSON.stringify(stale.body)).toBe(409);
    const [stored] = await db.select().from(timeEntries).where(eq(timeEntries.id, id));
    expect(stored).toMatchObject({ duration: '3.50', version: version + 1 });
  });
  test('keeps notification polling passive and expires an inactive browser session', async () => {
    await db.delete(authSession).where(eq(authSession.userId, ownerId));
    const headers = await signIn(ownerId);
    const [session] = await db.select().from(authSession).where(eq(authSession.userId, ownerId));
    const storedActivity = async () => {
      const [row] = await db.select().from(authSession).where(eq(authSession.id, session.id));
      return row.lastActivityAt;
    };
    const priorActivity = await storedActivity();
    expect((await request('/api/notifications', { headers })).status).toBe(200);
    expect(await storedActivity()).toEqual(priorActivity);
    const activity = await request<string>('/api/auth/activity', { method: 'POST', headers });
    expect(activity.status).toBe(204);
    expect(activity.body).toBe('');
    expect((await storedActivity()).getTime()).toBeGreaterThan(priorActivity.getTime());
    await db
      .update(authSession)
      .set({ lastActivityAt: new Date(0) })
      .where(eq(authSession.id, session.id));
    expect((await request('/api/notifications', { headers })).status).toBe(401);
    expect((await request('/api/auth/activity', { method: 'POST', headers })).status).toBe(401);
  });

  test('keeps the active role when changing a password and reports revoked sessions', async () => {
    await db.insert(userRoles).values({ userId: ownerId, roleId: reviewerRole });
    try {
      const current = await signIn(ownerId);
      const other = await signIn(ownerId);
      const switched = await request('/api/auth/switch-role', {
        method: 'POST',
        headers: current,
        payload: { roleId: reviewerRole },
      });
      expect(switched.status).toBe(200);
      const newPassword = `${password} updated`;
      const changed = await request('/api/auth/change-password', {
        method: 'POST',
        headers: current,
        payload: { currentPassword: password, newPassword },
      });
      expect(changed.status).toBe(200);
      const replacement = cookie(changed.cookies);
      try {
        const me = await request('/api/auth/me', { headers: replacement });
        expect(me.status).toBe(200);
        expect(me.body).toMatchObject({ role: reviewerRole });
        const revoked = await request('/api/notifications', { headers: other });
        expect(revoked.status).toBe(401);
        expect(revoked.body).toMatchObject({ errorCode: 'session_revoked' });
      } finally {
        const restored = await request('/api/auth/change-password', {
          method: 'POST',
          headers: replacement,
          payload: { currentPassword: newPassword, newPassword: password },
        });
        expect(restored.status).toBe(200);
      }
    } finally {
      await db
        .delete(userRoles)
        .where(and(eq(userRoles.userId, ownerId), eq(userRoles.roleId, reviewerRole)));
    }
  });

  test('starts OIDC sign-in with a configured provider on a separate private origin', async () => {
    const response = await request<{ url: string; redirect: boolean }>('/api/auth/sign-in/sso', {
      method: 'POST',
      payload: { providerId: fixtureProvider.id },
    });
    expect(response.status, 'configured private OIDC sign-in').toBe(200);
    expect(response.body.redirect).toBe(true);
    const authorization = new URL(response.body.url);
    expect(authorization.origin + authorization.pathname).toBe(
      fixtureProvider.authorizationEndpoint,
    );
    expect(authorization.searchParams.get('redirect_uri')).toBe(
      `${authConfiguration().origin}/api/auth/sso/callback/${fixtureProvider.id}`,
    );
    expect(authorization.searchParams.get('response_type')).toBe('code');
    expect(authorization.searchParams.get('code_challenge_method')).toBe('S256');
  });

  test.each(privateProvidersWithoutTrust)(
    'keeps private endpoint restrictions for $id even when another provider uses the same endpoints',
    async ({ id }) => {
      const response = await request('/api/auth/sign-in/sso', {
        method: 'POST',
        payload: { providerId: id },
      });
      expect(response.status).toBe(400);
      expect(response.body).toHaveProperty('code', 'discovery_private_host');
      expect(response.cookies).toEqual([]);
    },
  );

  test('keeps the Praetor browser origin requirement when a private OIDC provider opts in', async () => {
    const response = await request('/api/auth/sign-in/sso', {
      method: 'POST',
      headers: { origin: new URL(fixtureProvider.issuer).origin },
      payload: { providerId: fixtureProvider.id },
    });
    expect(response.status).toBe(403);
    expect(response.body).toEqual({ error: 'Untrusted origin' });
    expect(response.cookies).toEqual([]);
  });

  test('publishes only configured provider labels and protects administration and sign-out', async () => {
    const providers = await request('/api/auth/providers');
    expect(providers.body).toEqual(
      fixtureProviders.map(({ id, name, protocol }) => ({ id, name, protocol })),
    );
    const payload = {
      name: 'Fixture SSO user',
      username: `${prefix}-sso`,
      role: 'user',
      email: `${prefix}-sso@auth-contract.test`,
      authProviderId: fixtureProvider.id,
      authSubject: 'fixture-identity',
    };
    const signedOut = await request('/api/users', { method: 'POST', payload });
    expect(signedOut.status).toBe(401);
    const limited = await signIn(reviewerId);
    expect(
      (await request('/api/users', { method: 'POST', headers: limited, payload })).status,
    ).toBe(403);
    const admin = await signIn('u1');
    const deniedOrigin = await request('/api/users', {
      method: 'POST',
      headers: { ...admin, origin: 'https://other.example.test' },
      payload,
    });
    expect(deniedOrigin.status).toBe(403);

    expect(
      (await request('/api/auth/sso/register', { method: 'POST', headers: admin, payload: {} }))
        .status,
    ).toBe(404);
    expect((await request('/api/auth/sign-up/email', { method: 'POST', payload: {} })).status).toBe(
      404,
    );
    expect(
      (
        await request('/api/auth/admin/create-user', {
          method: 'POST',
          headers: limited,
          payload: {},
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await request('/api/users', {
          method: 'POST',
          headers: admin,
          payload: { ...payload, authProviderId: 'unknown' },
        })
      ).status,
    ).toBe(400);
    const created = await request<{ id: string }>('/api/users', {
      method: 'POST',
      headers: admin,
      payload,
    });
    expect(created.status).toBe(201);
    try {
      expect(
        await db.select().from(authAccount).where(eq(authAccount.userId, created.body.id)),
      ).toHaveLength(0);
      expect(
        await db.select().from(userRoles).where(eq(userRoles.userId, created.body.id)),
      ).toMatchObject([{ roleId: 'user' }]);
    } finally {
      await db.delete(users).where(eq(users.id, created.body.id));
    }
    const signOut = await request('/api/auth/sign-out', { method: 'POST', headers: admin });
    expect(signOut.status).toBe(200);
    expect((await request('/api/auth/me', { headers: admin })).status).toBe(401);
    expect(await db.select().from(authSession).where(eq(authSession.userId, 'u1'))).toHaveLength(0);
  });

  test('signs in directly and leaves retired authentication endpoints unregistered', async () => {
    const signedIn = await request('/api/auth/sign-in/email', {
      method: 'POST',
      payload: { email: loginEmail(ownerId), password },
    });
    expect(signedIn.status).toBe(200);
    expect(signedIn.body).not.toHaveProperty('twoFactorRedirect');
    expect(signedIn.body).not.toHaveProperty('user.twoFactorEnabled');
    const headers = cookie(signedIn.cookies);
    const me = await request('/api/auth/me', { headers });
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({ id: ownerId });
    expect(me.body).not.toHaveProperty('twoFactorEnabled');

    const admin = await signIn('u1');
    for (const path of ['/api/auth/mfa-policy', '/api/users/totp-exemption-options']) {
      expect((await request(path, { headers: admin })).status).toBe(404);
    }
    for (const path of [
      '/api/auth/two-factor/enable',
      '/api/auth/two-factor/disable',
      '/api/auth/two-factor/verify-totp',
      '/api/auth/two-factor/verify-backup-code',
      '/api/auth/two-factor/generate-backup-codes',
      `/api/users/${ownerId}/2fa/reset`,
    ]) {
      expect((await request(path, { method: 'POST', headers: admin, payload: {} })).status).toBe(
        404,
      );
    }
  });
});
