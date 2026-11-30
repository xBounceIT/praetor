import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../app.ts';
import { db } from '../../db/drizzle.ts';
import pool from '../../db/index.ts';
import {
  auditLogs,
  clients,
  projects,
  rolePermissions,
  roles,
  tasks,
  timeEntries,
  userClients,
  userProjects,
  userRoles,
  users,
  userTasks,
} from '../../db/schema/index.ts';
import { getPostgresTestConfig } from '../helpers/postgresTestConfig.ts';

type SessionResponse = { user: { username: string }; token: string };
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
const password = 'Fixture password for disposable database only';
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
    const passwordHash = await bcrypt.hash(password, 4);
    await db.transaction(async (tx) => {
      await tx.insert(roles).values([
        { id: memberRole, name: memberRole },
        { id: reviewerRole, name: reviewerRole },
      ]);
      await tx.insert(rolePermissions).values([
        { roleId: memberRole, permission: 'timesheets.tracker.view' },
        { roleId: memberRole, permission: 'timesheets.tracker.create' },
        { roleId: memberRole, permission: 'timesheets.tracker.update' },
        { roleId: reviewerRole, permission: 'timesheets.tracker_all.view' },
        { roleId: reviewerRole, permission: 'reports.cost.view' },
      ]);
      await tx.insert(users).values([
        {
          id: ownerId,
          name: 'Test member',
          username: ownerId,
          role: memberRole,
          passwordHash,
          avatarInitials: 'TM',
          costPerHour: '50.00',
        },
        {
          id: reviewerId,
          name: 'Test reviewer',
          username: reviewerId,
          role: reviewerRole,
          passwordHash,
          avatarInitials: 'TR',
        },
      ]);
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
      await tx.insert(tasks).values({ id: taskId, projectId, name: entry.task });
      await tx.insert(userClients).values({ userId: ownerId, clientId });
      await tx.insert(userProjects).values({ userId: ownerId, projectId });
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
          await tx.delete(users).where(inArray(users.id, [ownerId, reviewerId]));
          await tx.delete(clients).where(eq(clients.id, clientId));
          await tx.delete(roles).where(inArray(roles.id, [memberRole, reviewerRole]));
        });
      }
    } finally {
      await pool.end();
    }
  });

  async function request<Body = unknown>(
    url: string,
    {
      method = 'GET',
      headers,
      payload,
    }: {
      method?: 'GET' | 'POST' | 'PUT';
      headers?: Record<string, string>;
      payload?: object;
    } = {},
  ) {
    const response = await fetch(origin + url, {
      method,
      headers: {
        connection: 'close',
        ...headers,
        ...(payload ? { 'content-type': 'application/json' } : {}),
      },
      body: payload ? JSON.stringify(payload) : undefined,
    });
    return { status: response.status, body: (await response.json()) as Body };
  }

  async function signIn(username: string) {
    const response = await request<SessionResponse>('/api/auth/login', {
      method: 'POST',
      payload: { username, password },
    });
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    const session = response.body;
    expect(session.user.username).toBe(username);
    expect(session.token).toBeString();
    return { authorization: `Bearer ${session.token}` };
  }

  test('boots, authenticates against stored credentials, and records the session', async () => {
    const health = await request('/api/health');
    expect(health.status).toBe(200);
    expect(health.body).toHaveProperty('status', 'ok');
    expect((await request('/api/auth/me')).status).toBe(401);
    const headers = await signIn(ownerId);
    const currentUser = await request('/api/auth/me', { headers });
    expect(currentUser.status).toBe(200);
    expect(currentUser.body).toMatchObject({ id: ownerId, role: memberRole });
    const audit = await db.select().from(auditLogs).where(eq(auditLogs.userId, ownerId));
    expect(audit).toContainEqual(expect.objectContaining({ action: 'user.login' }));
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
});
