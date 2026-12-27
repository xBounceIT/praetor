import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../app.ts';
import { authConfiguration, getAuth, provisionAuthUser } from '../../auth/betterAuth.ts';
import { bindPendingOidcUser, pendingOidcSubject } from '../../auth/oidcBinding.ts';
import { ensureBootstrapAdmin } from '../../db/bootstrapAdmin.ts';
import { type DbExecutor, db, withDbTransaction } from '../../db/drizzle.ts';
import pool from '../../db/index.ts';
import {
  products,
  productTypes,
  productCategories,
  productPackages,
  productPackageItems,
  quotes,
  quoteCandidates,
  quoteItems,
  quoteCommunicationChannels,
  customerOffers,
  internalAssets,
  assetArchive,
  assetHistory,
  internalSubscriptions,
  inventoryOptions,
  inventoryUserFlags,
  auditLogs,
  authAccount,
  authBootstrap,
  authRateLimit,
  authSession,
  authUser,
  clientClassifications,
  clients,
  invoices,
  mutationReceipts,
  notifications,
  projects,
  projectRules,
  rolePermissions,
  roles,
  sales,
  saleItems,
  resales,
  resaleCategories,
  supplierInvoiceItems,
  supplierInvoices,
  supplierQuotes,
  supplierSales,
  supplierSaleItems,
  suppliers,
  tasks,
  timeEntries,
  userClients,
  userProjects,
  userRoles,
  users,
  userTasks,
  workUnits,
} from '../../db/schema/index.ts';
import { findSsoUser } from '../../repositories/authRepo.ts';
import * as clientOrders from '../../repositories/clientsOrdersRepo.ts';
import { findAssets } from '../../repositories/inventoryRepo.ts';
import * as invoicesRepo from '../../repositories/invoicesRepo.ts';
import * as projectMetrics from '../../repositories/projectMetricsRepo.ts';
import * as resalesRepo from '../../repositories/resalesRepo.ts';
import * as taskWrites from '../../repositories/tasksRepo.ts';
import { lockById, lockAssignmentUsers } from '../../repositories/usersRepo.ts';
import { runMutation } from '../../services/mutation.ts';
import { generateTimeReport, generateCompleteTimeReport } from '../../services/timeReports.ts';
import { getUserVisibilityScope } from '../../services/userVisibility.ts';
import { formatLocalDateOnly } from '../../utils/date.ts';
import { SupplierOrderReferenceConflict } from '../../utils/db-errors.ts';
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
const password = randomUUID().slice(0, 7);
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
  bindOnFirstLogin: true,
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
    process.env.BETTER_AUTH_SSO_AUTO_REDIRECT = 'true';
    process.env.BETTER_AUTH_SSO_AUTO_REDIRECT_PROVIDER_ID = fixtureProvider.id;
    await expect(ensureBootstrapAdmin({})).rejects.toThrow('required');
    await expect(ensureBootstrapAdmin({ BOOTSTRAP_ADMIN_EMAIL: adminEmail })).rejects.toThrow(
      'BOOTSTRAP_ADMIN_PASSWORD',
    );
    await expect(
      ensureBootstrapAdmin({ ...bootstrapEnv, BOOTSTRAP_ADMIN_EMAIL: 'invalid' }),
    ).rejects.toThrow('BOOTSTRAP_ADMIN_EMAIL');
    bootstrapResults = await Promise.all([
      ensureBootstrapAdmin(bootstrapEnv),
      ensureBootstrapAdmin(bootstrapEnv),
    ]);
    await withDbTransaction(async (tx) => {
      await tx.insert(roles).values([
        { id: memberRole, name: memberRole },
        { id: reviewerRole, name: reviewerRole },
      ]);
      await tx
        .insert(rolePermissions)
        .values([
          ...[memberRole, reviewerRole].flatMap((roleId) =>
            [
              'access.mcp.view',
              'access.mcp.write',
              'access.mcp.issue',
              'access.mcp.bulk',
              'inventory.assets.flags',
              'inventory.assets.history',
              'projects.assignments.tasks',
              'projects.assignments.projects',
            ].map((permission) => ({ roleId, permission })),
          ),
          ...[
            'timesheets.ril.save',
            'timesheets.ril.discard',
            'reports.time_report.export',
            'sales.supplier_quotes.upload',
            'sales.supplier_quotes.download',
            'sales.supplier_quotes.detach',
            'administration.general.brand',
          ].map((permission) => ({ roleId: memberRole, permission })),
          { roleId: reviewerRole, permission: 'projects.economics.view' },
          { roleId: memberRole, permission: 'timesheets.tracker.view' },
          { roleId: memberRole, permission: 'notifications.view' },
          { roleId: memberRole, permission: 'reports.time_report.view' },
          { roleId: memberRole, permission: 'timesheets.ril.view' },
          { roleId: memberRole, permission: 'sales.supplier_quotes.view' },
          { roleId: memberRole, permission: 'sales.supplier_quotes.update' },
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
        revenue: '15001.23',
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
      await tx.insert(tasks).values({ id: taskId, projectId, name: entry.task, revenue: '195.50' });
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
      serverOrigin = origin,
    }: {
      serverOrigin?: string;
      method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
      headers?: Record<string, string>;
      payload?: object;
    } = {},
  ) {
    const response = await fetch(serverOrigin + url, {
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
    expect(response.headers.get('access-control-allow-origin')).toBe(authConfiguration().origin);
    expect(response.headers.get('x-ratelimit-limit')).toBe('30');
    expect(response.body).not.toHaveProperty('token');
    expect(response.cookies.some((header) => header.includes('HttpOnly'))).toBe(true);
    return cookie(response.cookies);
  }

  test('rounds each task before summing project revenue after reload', async () => {
    const ids = [randomUUID(), randomUUID()];
    try {
      await db
        .insert(tasks)
        .values(ids.map((id) => ({ id, projectId, name: id, revenue: '10.17', duration: '1.50' })));
      const metrics = await projectMetrics.listForProjects([projectId], new Date());
      expect(metrics.get(projectId)?.revenue).toBe(195.5 + 30.52);
    } finally {
      await db.delete(tasks).where(inArray(tasks.id, ids));
    }
  });

  test('rounds each time report row before grouping for the table and CSV', async () => {
    const dates = ['2026-03-01', '2026-03-02'];
    const ids = dates.map(() => randomUUID());
    try {
      await db.insert(timeEntries).values(
        dates.map((date, index) => ({
          ...entry,
          date,
          id: ids[index],
          userId: ownerId,
          taskId,
          duration: '0.75',
          hourlyCost: '20.06',
        })),
      );
      for (const report of [generateTimeReport, generateCompleteTimeReport]) {
        const result = await report(
          {
            fromDate: dates[0],
            toDate: dates[1],
            clientId,
            projectIds: [projectId],
            task: null,
            noteContains: '',
            fields: ['duration', 'cost'],
            groupBy: ['project'],
            totalsOnly: false,
          },
          [ownerId],
          true,
        );
        expect(result.rows.map((row) => row.cost)).toEqual([15.05, 15.05, 30.1]);
        expect(result.totals.cost).toBe(30.1);
      }
    } finally {
      await db.delete(timeEntries).where(inArray(timeEntries.id, ids));
    }
  });

  test('receipts serialize one intent, isolate users and roll back failed work', async () => {
    const key = randomUUID();
    const action = 'test.deliver';
    const input = { target: 'inbox', version: 1 };
    const options = {
      userId: ownerId,
      key,
      action,
      input,
      execute: async (tx: DbExecutor) => {
        const id = randomUUID();
        await tx.insert(notifications).values({ id, userId: ownerId, type: 'test', title: key });
        return { value: id, resourceId: id };
      },
      replay: async (_tx: DbExecutor, id: string | null) => id,
    };
    const deliveries = () => db.select().from(notifications).where(eq(notifications.title, key));
    await expect(
      runMutation({
        ...options,
        execute: async (tx) => {
          await options.execute(tx);
          throw new Error('forced rollback');
        },
      }),
    ).rejects.toThrow('forced rollback');
    expect(await deliveries()).toHaveLength(0);
    const results = await Promise.all([
      runMutation(options),
      runMutation({ ...options, key: key.toUpperCase(), input: { version: 1, target: 'inbox' } }),
    ]);
    expect(results.filter((r) => r.replayed)).toHaveLength(1);
    expect(results[0].value).toBe(results[1].value);
    expect(await deliveries()).toHaveLength(1);
    await expect(
      runMutation({ ...options, input: { ...input, version: 2 } }),
    ).rejects.toMatchObject({ statusCode: 409 });
    await expect(runMutation({ ...options, action: 'other' })).rejects.toMatchObject({
      statusCode: 409,
    });
    const distinct = await Promise.all([
      runMutation({ ...options, key: randomUUID() }),
      runMutation({ ...options, userId: reviewerId }),
    ]);
    expect(distinct.every((r) => !r.replayed)).toBe(true);
    expect(await deliveries()).toHaveLength(3);
    await db
      .update(mutationReceipts)
      .set({ expiresAt: new Date(0) })
      .where(eq(mutationReceipts.key, key));
    expect((await runMutation(options)).replayed).toBe(false);
    expect(
      await db.select().from(mutationReceipts).where(eq(mutationReceipts.key, key)),
    ).toHaveLength(1);
    expect(await deliveries()).toHaveLength(4);
    await db.delete(notifications).where(eq(notifications.title, key));
  });

  describe('MCP domain contracts', () => {
    async function mcpToken(session: Record<string, string>, scope: 'full' | 'read_only') {
      const issued = await request<{ rawToken: string }>('/api/settings/mcp-tokens', {
        method: 'POST',
        headers: session,
        payload: { name: 'HTTP contract', scope },
      });
      expect(issued.status).toBe(201);
      return issued.body.rawToken;
    }

    const callTool = <StructuredContent = { status: number; body: unknown }>(
      token: string,
      name: string,
      args: Record<string, unknown> = {},
      serverOrigin = origin,
    ) =>
      request<{
        result: {
          structuredContent: StructuredContent;
          isError?: boolean;
          content: Array<{ text?: string; resource?: { blob: string; mimeType: string } }>;
        };
      }>('/api/mcp', {
        serverOrigin,
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          accept: 'application/json, text/event-stream',
          'mcp-protocol-version': '2025-06-18',
        },
        payload: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
      });

    let member: Record<string, string>;
    let secondMemberSession: Record<string, string>;
    let reader: string;
    let writer: string;
    let denied: string;
    let uploadRoot: string;
    const originalUploadPath = process.env.UPLOAD_PATH;
    const originalEncryptionKey = process.env.ENCRYPTION_KEY;

    beforeAll(async () => {
      uploadRoot = await mkdtemp(join(tmpdir(), 'praetor-mcp-contract-'));
      process.env.UPLOAD_PATH = uploadRoot;
      process.env.ENCRYPTION_KEY ??= randomUUID();
      member = await signIn(ownerId);
      // Share the second browser session across retry contracts within the login rate limit.
      secondMemberSession = await signIn(ownerId);
      reader = await mcpToken(member, 'read_only');
      writer = await mcpToken(member, 'full');
      denied = await mcpToken(await signIn(reviewerId), 'full');
    });
    afterAll(async () => {
      if (originalUploadPath === undefined) delete process.env.UPLOAD_PATH;
      else process.env.UPLOAD_PATH = originalUploadPath;
      if (originalEncryptionKey === undefined) delete process.env.ENCRYPTION_KEY;
      else process.env.ENCRYPTION_KEY = originalEncryptionKey;
      if (uploadRoot) await rm(uploadRoot, { recursive: true, force: true });
    });

    test('supplier quote intents serialize item edits, history restore, attachments and deletion', async () => {
      const path = '/api/sales/supplier-quotes';
      const id = prefix + '-supplier';
      const grants = ['create', 'delete', 'history', 'restore'].map(
        (op) => 'sales.supplier_quotes.' + op,
      );
      type Quote = { id: string; updatedAt: number; items: { id: string }[] };
      const send = (
        url: string,
        method: 'POST' | 'PUT' | 'DELETE',
        payload?: object,
        key: string = randomUUID(),
        headers = member,
      ) =>
        request<Quote>(url, { method, headers: { ...headers, 'idempotency-key': key }, payload });
      const version = (row: Quote) => '?expectedUpdatedAt=' + row.updatedAt;
      const create = {
        supplierId: id,
        communicationChannelId: 'qcc_email',
        expirationDate: '2099-12-31',
        items: [{ productName: prefix, quantity: 1, unitPrice: 810 }],
      };
      try {
        await db
          .insert(rolePermissions)
          .values(grants.map((permission) => ({ roleId: memberRole, permission })));
        await db.insert(suppliers).values({ id, name: prefix });
        const key = randomUUID();
        const [a, b] = await Promise.all([
          send(path, 'POST', create, key),
          send(path, 'POST', create, key, secondMemberSession),
        ]);
        expect(a.status).toBe(201);
        expect(a.body).toEqual(b.body);
        const url = path + '/' + a.body.id;
        const update = await send(url + version(a.body), 'PUT', { items: create.items });
        expect(update.status).toBe(200);
        expect(update.body.updatedAt).toBeGreaterThan(a.body.updatedAt);
        expect((await send(url + version(a.body), 'DELETE')).status).toBe(409);
        const history = () => request<{ id: string }[]>(url + '/versions', { headers: member });
        const versions = await history();
        expect(versions.body).toHaveLength(1);
        const restore =
          url + '/versions/' + versions.body[0].id + '/restore' + version(update.body);
        const restoreKey = randomUUID();
        const restored = await send(restore, 'POST', undefined, restoreKey);
        expect(restored.status).toBe(200);
        expect((await send(restore, 'POST', undefined, restoreKey)).body).toEqual(restored.body);
        expect((await history()).body).toHaveLength(2);
        // A client can source the newly restored line before the browser retries.
        await db.insert(clients).values({ id, name: id });
        try {
          const fields = {
            id,
            expirationDate: create.expirationDate,
            communicationChannelId: create.communicationChannelId,
          };
          await db.insert(quotes).values({ ...fields, clientId: id, clientName: id });
          await db.insert(quoteCandidates).values({ ...fields, name: id, quoteId: id });
          await db.insert(quoteItems).values({
            id,
            quoteId: id,
            candidateId: id,
            productName: id,
            supplierQuoteId: a.body.id,
            supplierQuoteItemId: restored.body.items[0].id,
          });
          const retry = await send(restore, 'POST', undefined, restoreKey);
          expect(retry.status).toBe(200);
          expect(retry.body).toMatchObject({ linkedClientQuoteId: id, items: restored.body.items });
          expect((await send(restore.split('?')[0] + version(retry.body), 'POST')).status).toBe(
            409,
          );
          expect((await history()).body).toHaveLength(2);
        } finally {
          await db.delete(quotes).where(eq(quotes.id, id));
          await db.delete(clients).where(eq(clients.id, id));
        }
        const args = {
          quoteId: a.body.id,
          expectedUpdatedAt: restored.body.updatedAt,
          fileName: 'fixture.pdf',
          mimeType: 'application/pdf',
          data: 'YWJj',
          idempotencyKey: randomUUID(),
        };
        const upload = () => {
          const body = new FormData();
          body.append('file', new Blob(['abc'], { type: args.mimeType }), args.fileName);
          return fetch(origin + url + '/attachments' + version(restored.body), {
            method: 'POST',
            body,
            headers: {
              ...member,
              origin: authConfiguration().origin,
              'idempotency-key': args.idempotencyKey,
            },
          });
        };
        const response = await upload();
        expect(response.status).toBe(201);
        const file = (await response.json()) as { id: string };
        // Replay the browser upload through MCP with the same actor and file bytes.
        const replay = await callTool<{ status: number; body: { id: string } }>(
          writer,
          'praetor_upload_supplier_quote_attachment',
          args,
        );
        expect(replay.body.result.structuredContent).toMatchObject({ status: 201, body: file });
        const del = url + version(restored.body);
        const deleteKey = randomUUID();
        expect((await send(del, 'DELETE', undefined, deleteKey)).status).toBe(409);
        const attachment = url + '/attachments/' + file.id;
        const detach = randomUUID();
        expect((await send(attachment, 'DELETE', undefined, detach)).status).toBe(204);
        expect((await send(attachment, 'DELETE', undefined, detach)).status).toBe(204);
        expect((await upload()).status).toBe(404);
        expect((await send(del, 'DELETE', undefined, deleteKey)).status).toBe(204);
        expect((await send(del, 'DELETE', undefined, deleteKey)).status).toBe(204);
        expect((await send(path, 'POST', create, key)).status).toBe(404);
      } finally {
        await db.delete(supplierQuotes).where(eq(supplierQuotes.supplierId, id));
        await db.delete(suppliers).where(eq(suppliers.id, id));
        await db
          .delete(rolePermissions)
          .where(
            and(
              eq(rolePermissions.roleId, memberRole),
              inArray(rolePermissions.permission, grants),
            ),
          );
      }
    });
    test('supplier order retries preserve customer links and one version per edit', async () => {
      const id = prefix + '-purchase',
        next = id + '2',
        path = '/api/accounting/supplier-orders';
      const grants = ['view', 'update', 'history', 'restore', 'delete'].map(
        (op) => 'accounting.supplier_orders.' + op,
      );
      type Row = { id: string; updatedAt: number; items: { id: string }[] };
      const send = (
        url: string,
        method: 'POST' | 'PUT' | 'DELETE',
        payload?: object,
        key: string = randomUUID(),
        headers = member,
      ) => request<Row>(url, { method, headers: { ...headers, 'idempotency-key': key }, payload });
      const version = (row: Row) => '?expectedUpdatedAt=' + row.updatedAt;
      const line = { id, productName: prefix, unitPrice: 100, quantity: 1 };
      const versions = async () =>
        (await request<{ id: string }[]>(path + '/' + next + '/versions', { headers: member }))
          .body;
      try {
        await db
          .insert(rolePermissions)
          .values(grants.map((permission) => ({ roleId: memberRole, permission })));
        await db.insert(suppliers).values({ id, name: prefix });
        await db.insert(supplierSales).values({ id, supplierId: id, supplierName: prefix });
        await db
          .insert(supplierSaleItems)
          .values({ ...line, saleId: id, quantity: '1', unitPrice: '100' });
        await db.insert(saleItems).values({
          id,
          saleId: orderIds[0],
          supplierSaleId: id,
          supplierSaleItemId: id,
          productName: prefix,
        });
        const row = (await request<Row[]>(path, { headers: member })).body.find((r) => r.id === id);
        if (!row) throw new Error('Missing supplier order');
        const edit = path + '/' + id + version(row),
          key = randomUUID(),
          payload = { id: next, items: [line] };
        const [a, b] = await Promise.all([
          send(edit, 'PUT', payload, key),
          send(edit, 'PUT', payload, key, secondMemberSession),
        ]);
        expect(a.status).toBe(200);
        expect(a.body).toEqual(b.body);
        expect(a.body.items[0].id).toBe(id);
        expect((await db.select().from(saleItems).where(eq(saleItems.id, id)))[0]).toMatchObject({
          supplierSaleId: next,
          supplierSaleItemId: id,
        });
        // Simulate a pre-upgrade replacement that orphaned a text-only item reference.
        await db
          .update(saleItems)
          .set({ supplierSaleItemId: 'old-item' })
          .where(eq(saleItems.id, id));
        const customerLines = await clientOrders.findItemsForOrder(orderIds[0]);
        const preserved = await clientOrders.replaceItems(
          orderIds[0],
          customerLines.map((row) => ({ ...row, note: 'new note' })),
        );
        expect(preserved[0]).toMatchObject({ supplierSaleItemId: 'old-item', note: 'new note' });
        await expect(
          clientOrders.replaceItems(
            orderIds[0],
            preserved.map((row) => ({ ...row, supplierSaleItemId: 'another-orphan' })),
          ),
        ).rejects.toBeInstanceOf(SupplierOrderReferenceConflict);
        await db.update(saleItems).set({ supplierSaleItemId: id }).where(eq(saleItems.id, id));
        const current = path + '/' + next + version(a.body);
        expect((await send(current, 'PUT', { items: [{ ...line, id: 'new' }] })).status).toBe(409);
        const history = await versions();
        expect(history).toHaveLength(1);
        const restore = path + '/' + next + '/versions/' + history[0].id + '/restore',
          restoreKey = randomUUID();
        const restored = await send(restore + version(a.body), 'POST', undefined, restoreKey);
        expect(restored.status).toBe(200);
        const mcp = await callTool<{ body: Row }>(writer, 'praetor_mutate', {
          path: restore,
          method: 'POST',
          query: { expectedUpdatedAt: a.body.updatedAt },
          idempotencyKey: restoreKey,
        });
        expect(mcp.body.result.structuredContent.body).toEqual(restored.body);
        expect(await versions()).toHaveLength(2);
        expect((await send(current, 'DELETE')).status).toBe(409);
        const del = path + '/' + next + version(restored.body),
          delKey = randomUUID();
        expect((await send(del, 'DELETE', undefined, delKey)).status).toBe(409);
        await db.delete(saleItems).where(eq(saleItems.id, id));
        expect((await send(del, 'DELETE', undefined, delKey)).status).toBe(204);
        expect((await send(del, 'DELETE', undefined, delKey)).status).toBe(204);
      } finally {
        await db.delete(saleItems).where(eq(saleItems.id, id));
        await db.delete(supplierSales).where(eq(supplierSales.supplierId, id));
        await db.delete(suppliers).where(eq(suppliers.id, id));
        await db
          .delete(rolePermissions)
          .where(
            and(
              eq(rolePermissions.roleId, memberRole),
              inArray(rolePermissions.permission, grants),
            ),
          );
      }
    });

    test('supplier invoice retries preserve payments, dates and authoritative totals', async () => {
      const path = '/api/accounting/supplier-invoices';
      const id = prefix + '-supplier';
      const grants = ['view', 'create', 'update', 'payment', 'transition', 'delete'].map(
        (op) => 'accounting.supplier_invoices.' + op,
      );
      type Invoice = {
        id: string;
        updatedAt: number;
        amountPaid: number;
        total: number;
        subtotal: number;
        issueDate: string;
        dueDate: string;
      };
      const send = (
        url: string,
        method: 'POST' | 'PUT' | 'DELETE',
        payload?: object,
        key: string = randomUUID(),
        headers = member,
      ) =>
        request<Invoice>(url, { method, headers: { ...headers, 'idempotency-key': key }, payload });
      const url = (row: Invoice) => path + '/' + row.id + '?expectedUpdatedAt=' + row.updatedAt;
      const create = {
        id,
        supplierId: id,
        supplierName: prefix,
        issueDate: '2026-01-02',
        dueDate: '2026-02-02',
        items: [{ quantity: 3, unitPrice: 270, description: prefix }],
      };
      try {
        await db
          .insert(rolePermissions)
          .values(grants.map((permission) => ({ roleId: memberRole, permission })));
        await db.insert(suppliers).values({ id, name: prefix });
        const key = randomUUID();
        expect((await send(path, 'POST', { ...create, total: 1 }, key)).status).toBe(400);
        const [a, b] = await Promise.all([
          send(path, 'POST', create, key),
          send(path, 'POST', create, key, secondMemberSession),
        ]);
        expect(a.status).toBe(201);
        expect(a.body).toEqual(b.body);
        expect(a.body).toMatchObject({
          total: 810,
          subtotal: 810,
          amountPaid: 0,
          issueDate: create.issueDate,
          dueDate: create.dueDate,
        });
        expect((await send(path, 'POST', { ...create, notes: 'changed' }, key)).status).toBe(409);
        const first = url(a.body);
        expect((await send(first, 'PUT', { status: 'paid', amountPaid: 0 })).status).toBe(400);
        expect(
          (
            await send(first, 'PUT', {
              items: [{ ...create.items[0], quantity: 4 }],
              status: 'paid',
              amountPaid: 810,
            })
          ).status,
        ).toBe(400);
        const payment = randomUUID();
        const part = await send(first, 'PUT', { amountPaid: 270 }, payment);
        expect(part.body.amountPaid).toBe(270);
        const race = await Promise.all([
          send(url(part.body), 'PUT', { amountPaid: 540 }),
          send(url(part.body), 'PUT', { amountPaid: 600 }, randomUUID(), secondMemberSession),
        ]);
        expect(race.map((r) => r.status).sort()).toEqual([200, 409]);
        const current = race.find((r) => r.status === 200)?.body;
        if (!current) throw new Error('No successful payment');
        expect((await send(first, 'PUT', { amountPaid: 270 }, payment)).body).toEqual(current);
        const mcp = await callTool<{ body: Invoice }>(writer, 'praetor_mutate', {
          path,
          method: 'POST',
          body: create,
          idempotencyKey: key,
        });
        expect(mcp.body.result.structuredContent.body).toEqual(current);
        expect((await send(first, 'DELETE')).status).toBe(409);
        const del = randomUUID();
        expect((await send(url(current), 'DELETE', undefined, del)).status).toBe(204);
        expect((await send(path, 'POST', create, key)).status).toBe(404);
        const replacement = await send(path, 'POST', create);
        expect(replacement.status).toBe(201);
        expect((await send(path, 'POST', create, key)).status).toBe(404);
        expect((await send(url(current), 'DELETE', undefined, del)).status).toBe(204);
        // Older clients omit line ids. Use the stored document contract before pricing.
        await db
          .update(supplierInvoiceItems)
          .set({ pricingSemanticsVersion: 1 })
          .where(eq(supplierInvoiceItems.invoiceId, id));
        const legacy = await send(url(replacement.body), 'PUT', {
          items: [
            {
              quantity: 1,
              unitPrice: 100,
              description: prefix,
              durationUnit: 'years',
              durationMonths: 12,
            },
          ],
        });
        expect(legacy.body).toMatchObject({
          subtotal: 1200,
          total: 1200,
          items: [{ pricingSemanticsVersion: 1 }],
        });
        expect((await send(url(legacy.body), 'DELETE')).status).toBe(204);
      } finally {
        await db.delete(supplierInvoices).where(eq(supplierInvoices.id, id));
        await db.delete(suppliers).where(eq(suppliers.id, id));
        await db
          .delete(rolePermissions)
          .where(
            and(
              eq(rolePermissions.roleId, memberRole),
              inArray(rolePermissions.permission, grants),
            ),
          );
      }
    });
    test('view creation distinguishes identical new views from lost responses across sessions', async () => {
      const permission = 'access.views.create';
      await db.insert(rolePermissions).values([
        { roleId: memberRole, permission },
        { roleId: memberRole, permission: 'access.views.delete' },
      ]);
      // Keep this burst independent of the shared Fastify instance used by other workflows.
      let viewsApp: FastifyInstance | undefined;
      try {
        viewsApp = await buildApp();
        const serverOrigin = await viewsApp.listen({ host: '127.0.0.1', port: 0 });
        const key = randomUUID();
        const create = (session: typeof member, intent = key, name = 'Layout') =>
          request<{ id: string }>('/api/views', {
            serverOrigin,
            method: 'POST',
            headers: { ...session, 'idempotency-key': intent },
            payload: { kind: 'table', scopeKey: prefix, name, config: { hiddenColIds: [] } },
          });
        const [a, b, c] = await Promise.all([
          create(member),
          create(secondMemberSession),
          create(member, randomUUID()),
        ]);
        expect([a.status, b.status, c.status]).toEqual([201, 201, 201]);
        expect(a.body.id).toBe(b.body.id);
        expect(c.body.id).not.toBe(a.body.id);
        const mcp = {
          path: '/api/views',
          method: 'POST',
          body: { kind: 'table', scopeKey: prefix, name: 'Layout', config: { hiddenColIds: [] } },
          idempotencyKey: key,
        };
        const expected = { status: 201, body: { id: a.body.id } };
        expect(
          (await callTool(writer, 'praetor_mutate', mcp, serverOrigin)).body.result
            .structuredContent,
        ).toMatchObject(expected);
        expect(
          (await callTool(writer, 'praetor_bulk_mutate', { requests: [mcp, mcp] }, serverOrigin))
            .body.result.structuredContent,
        ).toMatchObject({ results: [expected, expected] });
        expect((await create(member, key, 'another')).status).toBe(409);
        expect((await create(secondMemberSession)).body.id).toBe(a.body.id);
        expect(
          await db
            .select()
            .from(auditLogs)
            .where(
              and(eq(auditLogs.entityId, a.body.id), eq(auditLogs.action, 'saved_view.created')),
            ),
        ).toHaveLength(1);
        const save = (intent: string, kind: string, config: object, owner = ownerId) =>
          request<{ id: string }>('/api/views', {
            serverOrigin,
            method: 'POST',
            headers: { ...member, 'idempotency-key': intent, 'x-praetor-view-owner': owner },
            payload: {
              kind,
              scopeKey: kind === 'report' ? 'reports.time_report' : prefix,
              name: prefix,
              config,
            },
          });
        const dashboardKey = randomUUID();
        expect((await save(dashboardKey, 'dashboard', { layout: [] }, reviewerId)).status).toBe(
          409,
        );
        const dashboard = await save(dashboardKey, 'dashboard', { layout: [] });
        expect(dashboard.status).toBe(201);
        expect((await save(dashboardKey, 'dashboard', { layout: [] })).body.id).toBe(
          dashboard.body.id,
        );
        const favoriteKey = randomUUID();
        const report = {
          periodPreset: 'this_month',
          fromDate: '2026-07-01',
          toDate: '2026-07-31',
          userIds: [ownerId],
          clientId: null,
          projectIds: [],
          task: null,
          noteContains: '',
          fields: ['client', 'duration'],
          groupBy: [],
          totalsOnly: false,
        };
        const favorite = await save(favoriteKey, 'report', report);
        expect(favorite.status).toBe(201);
        expect((await save(favoriteKey, 'report', report)).body.id).toBe(favorite.body.id);
        expect((await save(randomUUID(), 'report', report)).status).toBe(409);
        await db
          .delete(rolePermissions)
          .where(
            and(eq(rolePermissions.roleId, memberRole), eq(rolePermissions.permission, permission)),
          );
        expect((await create(member)).status).toBe(403);
        await db.insert(rolePermissions).values({ roleId: memberRole, permission });
        expect(
          (
            await request('/api/views/' + a.body.id, {
              serverOrigin,
              method: 'DELETE',
              headers: member,
            })
          ).status,
        ).toBe(204);
        expect((await create(member)).status).toBe(404);
      } finally {
        try {
          await viewsApp?.close();
        } finally {
          await db
            .delete(rolePermissions)
            .where(
              and(
                eq(rolePermissions.roleId, memberRole),
                inArray(rolePermissions.permission, [permission, 'access.views.delete']),
              ),
            );
        }
      }
    });

    test('single inbox intents survive lost responses, concurrent requests and deletion', async () => {
      const id = randomUUID();
      const other = randomUUID();
      const readKey = randomUUID();
      const deleteKey = randomUUID();
      const send = (method: 'PUT' | 'DELETE', key: string, target: string = id) =>
        request('/api/notifications/' + target + (method === 'PUT' ? '/read' : ''), {
          method,
          headers: { ...member, 'idempotency-key': key },
        });
      try {
        await db.insert(notifications).values(
          [id, other].map((item) => ({
            id: item,
            userId: ownerId,
            type: 'test',
            title: 'test',
          })),
        );
        const staleTab = {
          ...member,
          'x-praetor-inbox-owner': reviewerId,
          'idempotency-key': readKey,
        };
        expect((await request('/api/notifications', { headers: staleTab })).status).toBe(409);
        expect(
          (await request('/api/notifications/read-all', { method: 'PUT', headers: staleTab }))
            .status,
        ).toBe(409);
        expect(
          (await request('/api/notifications/' + id, { method: 'DELETE', headers: staleTab }))
            .status,
        ).toBe(409);
        expect((await send('DELETE', 'invalid')).status).toBe(400);
        const mark = () => send('PUT', readKey);
        expect((await Promise.all([mark(), mark()])).map((r) => r.status)).toEqual([200, 200]);
        expect((await send('DELETE', readKey)).status).toBe(409);
        expect((await send('PUT', readKey, other)).status).toBe(409);
        const remove = () => send('DELETE', deleteKey);
        expect((await Promise.all([remove(), remove()])).map((r) => r.status)).toEqual([204, 204]);
        expect((await remove()).status).toBe(204);
        expect((await mark()).status).toBe(200);
        for (const [name, idempotencyKey] of [
          ['praetor_mark_notification_read', readKey],
          ['praetor_delete_notification', deleteKey],
        ] as const) {
          const args = { id, idempotencyKey };
          expect(
            (await callTool<{ success: boolean }>(writer, name, args)).body.result
              .structuredContent,
          ).toEqual({ success: true });
          expect((await callTool(reader, name, args)).body.result.isError).toBe(true);
        }
        const fresh = randomUUID();
        expect((await send('DELETE', fresh)).status).toBe(404);
        // Failure does not consume the key. A distinct action can still remove the other row.
        expect((await send('DELETE', fresh, other)).status).toBe(204);
      } finally {
        await db.delete(notifications).where(inArray(notifications.id, [id, other]));
      }
    });

    test('distinct delete intents and the full badge reconcile beyond the first 50 rows', async () => {
      const ids = Array.from({ length: 52 }, () => randomUUID());
      const snapshot = async () =>
        (
          await request<{ notifications: { id: string }[]; unreadCount: number }>(
            '/api/notifications',
            { headers: member },
          )
        ).body;
      const before = await snapshot();
      try {
        await db
          .insert(notifications)
          .values(ids.map((id) => ({ id, userId: ownerId, type: 'test', title: 'test' })));
        const list = await snapshot();
        expect(list.notifications).toHaveLength(50);
        expect(list.unreadCount).toBe(before.unreadCount + ids.length);
        const remove = () =>
          request('/api/notifications/' + ids[0], {
            method: 'DELETE',
            headers: { ...member, 'idempotency-key': randomUUID() },
          });
        const responses = await Promise.all([remove(), remove()]);
        expect(responses.map((r) => r.status).sort()).toEqual([204, 404]);
        expect((await snapshot()).unreadCount).toBe(list.unreadCount - 1);
      } finally {
        await db.delete(notifications).where(inArray(notifications.id, ids));
      }
    });

    test('resale intents replay across sessions and MCP, preserving intervening activity edits', async () => {
      const grants = [
        'projects.economics.view',
        'projects.economics.edit',
        'projects.resales.view',
        'projects.resales.create',
        'projects.resales.update',
        'projects.resales.delete',
      ];
      const path = '/api/projects/resales';
      const categories = path + '/categories';
      const supplierId = prefix + '-resale';
      const maxName = prefix.padEnd(99, 'a') + '📦';
      const second = secondMemberSession;
      type Row = { id: string; updatedAt: number };
      type Resale = resalesRepo.Resale & { createdActivityId?: string };
      const write = <T = Resale>(
        url: string,
        method: 'POST' | 'PUT' | 'DELETE',
        payload?: object,
        key: string = randomUUID(),
        session = member,
      ) => request<T>(url, { method, headers: { ...session, 'idempotency-key': key }, payload });
      const version = (row: Row) => '?expectedUpdatedAt=' + row.updatedAt;
      try {
        await db
          .insert(rolePermissions)
          .values(grants.map((permission) => ({ roleId: memberRole, permission })));
        await db.insert(suppliers).values({ id: supplierId, name: prefix });
        await db.insert(supplierSales).values({ id: supplierId, supplierId, supplierName: prefix });
        await db.insert(saleItems).values({
          id: supplierId,
          saleId: orderIds[0],
          supplierSaleId: supplierId,
          productName: prefix,
        });
        const key = randomUUID();
        const category = { name: prefix };
        const [first, retry] = await Promise.all([
          write<Row>(categories, 'POST', category, key),
          write<Row>(categories, 'POST', category, key, second),
        ]);
        expect(first.status).toBe(201);
        expect(retry.body).toEqual(first.body);
        const cat = categories + '/' + first.body.id;
        const boundary = await write<Row & { name: string }>(cat + version(first.body), 'PUT', {
          name: ' ' + maxName + ' ',
        });
        expect(boundary.body.name).toBe(maxName);
        const renamed = await write<Row>(cat + version(boundary.body), 'PUT', { name: supplierId });
        expect(renamed.status).toBe(200);
        expect((await write(cat + version(first.body), 'DELETE')).status).toBe(409);
        const item = {
          name: 'a'.repeat(254) + '📦',
          categoryId: first.body.id,
          cost: 10.01,
          revenue: 20,
          billingFrequency: 'monthly',
        };
        const body = {
          clientOrderId: orderIds[0],
          supplierOrderId: supplierId,
          startDate: '2026-01-03',
          dueDate: '2026-02-03',
          activities: [{ ...item, cost: '9999999999999,99', revenue: '9999999999999,99' }],
        };
        const longName = { name: 'a'.repeat(101) };
        const oversized = { ...item, name: item.name + 'b' };
        const categoryCount = async () =>
          (
            await request<(Row & { activityCount: number })[]>(categories, { headers: member })
          ).body.find((row) => row.id === first.body.id)?.activityCount;
        const overflow = { ...item, cost: 10_000_000_000_000 };
        const badCategory = await write(categories, 'POST', longName);
        const badCost = await write(path, 'POST', { ...body, activities: [overflow] });
        expect(badCategory.status).toBe(400);
        expect(badCost.status).toBe(400);
        expect((await write(cat + version(renamed.body), 'PUT', longName)).status).toBe(400);
        const createKey = randomUUID();
        expect(
          (
            await write(
              path,
              'POST',
              { ...body, activities: [item, { ...item, categoryId: prefix + '-gone' }] },
              createKey,
            )
          ).status,
        ).toBe(409);
        const excessRevenue = { ...item, revenue: 10_000_000_000_000 };
        const invalid = await write(
          path,
          'POST',
          { ...body, activities: [item, excessRevenue] },
          createKey,
        );
        expect(invalid.status).toBe(400);
        expect(invalid.body).toMatchObject({ error: 'revenue must not exceed 9999999999999.99' });
        expect(
          (await write(path, 'POST', { ...body, activities: [item, oversized] }, createKey)).status,
        ).toBe(400);
        expect(await categoryCount()).toBe(0);
        const created = await write(path, 'POST', body, createKey);
        expect(created.status).toBe(201);
        expect(created.body.activities[0].revenue).toBe(9_999_999_999_999.99);
        expect(created.body.activities[0].cost).toBe(9_999_999_999_999.99);
        expect((await write(path, 'POST', body)).status).toBe(409);
        const url = path + '/' + created.body.id;
        const edited = await write(url + version(created.body), 'PUT', { notes: 'after create' });
        expect(edited.status).toBe(200);
        const activities = url + '/activities';
        const addKey = randomUUID();
        expect((await write(activities, 'POST', excessRevenue, addKey)).status).toBe(400);
        expect((await write(activities, 'POST', oversized, addKey)).status).toBe(400);
        expect(await categoryCount()).toBe(1);
        const [added, replayed] = await Promise.all([
          write(activities, 'POST', item, addKey),
          write(activities, 'POST', item, addKey, second),
        ]);
        expect(added.body.activities).toHaveLength(2);
        const newActivity = added.body.activities.find(
          (row) => row.id !== created.body.activities[0].id,
        );
        if (!newActivity) throw new Error('Missing created activity');
        // Either caller can win. Only the actual insert knows the created activity.
        const { createdActivityId: firstId, ...firstResale } = added.body;
        const { createdActivityId: secondId, ...secondResale } = replayed.body;
        expect([firstId, secondId].filter((id) => id !== undefined)).toEqual([newActivity.id]);
        expect(secondResale).toEqual(firstResale);
        const receipt = async () =>
          db
            .select({
              resourceId: mutationReceipts.resourceId,
              expiresAt: mutationReceipts.expiresAt,
            })
            .from(mutationReceipts)
            .where(eq(mutationReceipts.key, addKey));
        const recorded = await receipt();
        expect(recorded).toEqual([{ resourceId: created.body.id, expiresAt: expect.any(Date) }]);
        expect(recorded[0].expiresAt.getTime() - Date.now()).toBeGreaterThan(23 * 60 * 60 * 1000);
        // The previous reader can still load the parent. A staged child reader
        // must also identify the exact row without matching sibling values.
        expect(await resalesRepo.findById(created.body.id)).toEqual(firstResale);
        expect(await resalesRepo.findActivityCreation(created.body.id, newActivity.id, db)).toEqual(
          { ...firstResale, createdActivityId: newActivity.id },
        );
        expect(await categoryCount()).toBe(2);
        expect((await write(activities, 'POST', { ...item, cost: 12 }, addKey)).status).toBe(409);
        const distinct = await Promise.all([
          write(activities, 'POST', item),
          write(activities, 'POST', item),
        ]);
        expect(distinct.map((r) => r.body.activities.length).sort()).toEqual([3, 4]);
        expect((await write(url + version(edited.body), 'DELETE')).status).toBe(409);
        const original = created.body.activities[0];
        const child = activities + '/' + original.id;
        const stale = child + version(original);
        const readResale = async () =>
          (await request<Resale[]>(path, { headers: member })).body.find(
            (row) => row.id === created.body.id,
          );
        const before = await readResale();
        expect(before?.activities).toHaveLength(4);
        expect(await categoryCount()).toBe(4);
        expect((await write(stale, 'PUT', { name: oversized.name, released: true })).status).toBe(
          400,
        );
        expect(await readResale()).toEqual(before);
        expect(
          (await write(stale, 'PUT', { released: true, revenue: '10000000000000,00' })).status,
        ).toBe(400);
        expect(await readResale()).toEqual(before);
        expect((await write(stale, 'PUT', { cost: '10000000000000,00' })).status).toBe(400);
        expect((await write(activities, 'POST', overflow)).status).toBe(400);
        const changes = await Promise.all([
          write(stale, 'PUT', { released: true }),
          write(stale, 'PUT', { cost: 22 }),
        ]);
        expect(changes.map((r) => r.status).sort()).toEqual([200, 409]);
        const current = changes
          .find((r) => r.status === 200)
          ?.body.activities.find((row) => row.id === original.id);
        if (!current) throw new Error('Missing updated activity');
        expect((await write(stale, 'DELETE')).status).toBe(409);
        const replay = await callTool<{ status: number; body: Resale }>(writer, 'praetor_mutate', {
          path: activities,
          method: 'POST',
          body: item,
          idempotencyKey: addKey,
        });
        expect(replay.body.result.structuredContent.body.activities).toHaveLength(4);
        expect(replay.body.result.structuredContent.body.createdActivityId).toBeUndefined();
        expect(await receipt()).toEqual(recorded);
        expect((await write(child, 'DELETE')).status).toBe(400);
        expect(
          (await write(child + version(current), 'PUT', { categoryId: prefix + '-gone' })).status,
        ).toBe(409);
        const removeKey = randomUUID();
        const removed = await write(child + version(current), 'DELETE', undefined, removeKey);
        expect(removed.body.activities).toHaveLength(3);
        expect(await resalesRepo.findActivityCreation(created.body.id, original.id, db)).toEqual(
          await resalesRepo.findById(created.body.id),
        );
        expect(await categoryCount()).toBe(3);
        expect(
          (await write(child + version(current), 'DELETE', undefined, removeKey)).body,
        ).toEqual(removed.body);
        const deletions = await db
          .select()
          .from(auditLogs)
          .where(
            and(
              eq(auditLogs.entityId, original.id),
              eq(auditLogs.action, 'resale_activity.deleted'),
            ),
          );
        expect(deletions).toHaveLength(1);
        const remove = url + version(removed.body);
        const deleteKey = randomUUID();
        expect((await write(remove, 'DELETE', undefined, deleteKey)).status).toBe(204);
        expect((await write(remove, 'DELETE', undefined, deleteKey)).status).toBe(204);
        expect((await write(path, 'POST', body, createKey)).status).toBe(404);
        expect(await categoryCount()).toBe(0);
        expect((await write(cat + version(renamed.body), 'DELETE')).status).toBe(204);
        await db
          .delete(rolePermissions)
          .where(
            and(
              eq(rolePermissions.roleId, memberRole),
              eq(rolePermissions.permission, 'projects.resales.create'),
            ),
          );
        expect((await write(categories, 'POST', category, key)).status).toBe(403);
      } finally {
        await db.delete(resales).where(eq(resales.supplierOrderId, supplierId));
        await db
          .delete(resaleCategories)
          .where(inArray(resaleCategories.name, [prefix, supplierId, maxName]));
        await db.delete(saleItems).where(eq(saleItems.id, supplierId));
        await db.delete(supplierSales).where(eq(supplierSales.id, supplierId));
        await db.delete(suppliers).where(eq(suppliers.id, supplierId));
        await db
          .delete(rolePermissions)
          .where(
            and(
              eq(rolePermissions.roleId, memberRole),
              inArray(rolePermissions.permission, grants),
            ),
          );
      }
    });

    test('project creation commits one aggregate per intent and checks draft permissions on replay', async () => {
      const grants = [
        'projects.manage_all.create',
        'projects.manage.link',
        'projects.tasks.create',
      ];
      const key = randomUUID();
      const payload = {
        name: prefix + '-aggregate',
        clientId,
        tipo: 'attivo',
        orderId: orderIds[2],
        startDate: '2026-01-01',
        endDate: '2026-12-31',
        billingType: 'time_and_materials',
        draftTasks: [{ name: 'one', billingType: 'retainer', duration: 1.5 }, { name: 'two' }],
      };
      const create = (intent: string = key, body: object = payload) =>
        request<{ id: string; billingType: string }>('/api/projects', {
          method: 'POST',
          headers: { ...member, 'Idempotency-Key': intent },
          payload: body,
        });
      await db
        .insert(rolePermissions)
        .values(grants.map((permission) => ({ roleId: memberRole, permission })));
      try {
        const insert = taskWrites.create;
        const failed = spyOn(taskWrites, 'create').mockImplementation(async (task, tx) => {
          if (task.name === 'two') throw new Error('synthetic failure after first draft');
          return insert(task, tx);
        });
        try {
          expect((await create()).status).toBe(500);
          expect(failed).toHaveBeenCalledTimes(2);
          expect(
            await db.select().from(projects).where(eq(projects.name, payload.name)),
          ).toHaveLength(0);
        } finally {
          failed.mockRestore();
        }
        const [a, b] = await Promise.all([create(), create()]);
        expect([a.status, b.status]).toEqual([201, 201]);
        expect(a.body.id).toBe(b.body.id);
        expect([a.body.billingType, b.body.billingType]).toEqual(['mixed', 'mixed']);
        expect((await create()).body.id).toBe(a.body.id);
        const mcp = await callTool<{ status: number; body: { id: string } }>(
          writer,
          'praetor_mutate',
          { path: '/api/projects/', method: 'POST', body: payload, idempotencyKey: key },
        );
        expect(mcp.body.result.structuredContent).toMatchObject({
          status: 201,
          body: { id: a.body.id },
        });
        expect(
          await db
            .select()
            .from(auditLogs)
            .where(and(eq(auditLogs.entityId, a.body.id), eq(auditLogs.action, 'project.created'))),
        ).toHaveLength(1);
        const rows = await db
          .select()
          .from(tasks)
          .where(eq(tasks.projectId, a.body.id))
          .orderBy(tasks.name);
        expect(rows.map((row) => [row.name, row.duration])).toEqual([
          ['one', '1.50'],
          ['two', '1.00'],
        ]);
        expect((await create(key, { ...payload, draftTasks: [] })).status).toBe(409);
        const otherKey = randomUUID();
        const other = await create(otherKey);
        expect(other.status).toBe(201);
        expect(other.body.id).not.toBe(a.body.id);
        await db.delete(projects).where(eq(projects.id, other.body.id));
        // Deletion also removes the scoped creator’s assignment.
        expect((await create(otherKey)).status).toBe(403);
        const invalid = await create(randomUUID(), {
          ...payload,
          draftTasks: [{ name: 'valid' }, { name: '  ' }],
        });
        expect(invalid.status).toBe(400);
        expect(
          await db.select().from(projects).where(eq(projects.name, payload.name)),
        ).toHaveLength(1);
        await db
          .delete(rolePermissions)
          .where(
            and(
              eq(rolePermissions.roleId, memberRole),
              eq(rolePermissions.permission, 'projects.tasks.create'),
            ),
          );
        expect((await create()).status).toBe(403);
      } finally {
        await db.delete(projects).where(eq(projects.name, payload.name));
        await db
          .delete(rolePermissions)
          .where(
            and(
              eq(rolePermissions.roleId, memberRole),
              inArray(rolePermissions.permission, grants),
            ),
          );
      }
    });

    test('rule intents serialize configuration edits without replaying stale writes or deletes', async () => {
      const path = '/api/projects/' + projectId + '/rules';
      const grants = [
        'projects.rules.view',
        'projects.rules.create',
        'projects.rules.update',
        'projects.rules.delete',
      ];
      const key = randomUUID();
      const payload = {
        name: 'Draft warning',
        field: 'hours_to_date',
        operator: 'gte',
        value: '80',
        actionType: 'notify',
        actionConfig: { recipientUserIds: [ownerId] },
        isEnabled: false,
      };
      type Rule = { id: string; configVersion: number; name: string };
      const write = (
        method: 'POST' | 'PUT' | 'DELETE',
        suffix: string,
        body?: object,
        intent: string = randomUUID(),
      ) =>
        request<Rule>(path + suffix, {
          headers: { ...member, 'Idempotency-Key': intent },
          method,
          payload: body,
        });
      await db
        .insert(rolePermissions)
        .values(grants.map((permission) => ({ roleId: memberRole, permission })));
      try {
        const create = () => write('POST', '', payload, key);
        const [a, b] = await Promise.all([create(), create()]);
        expect(a.status, JSON.stringify(a.body)).toBe(201);
        expect(b.body.id).toBe(a.body.id);
        expect(a.body.configVersion).toBe(0);
        const suffix = '/' + a.body.id;
        expect((await write('PUT', suffix, { name: 'missing' })).status).toBe(400);
        expect((await write('DELETE', suffix)).status).toBe(400);
        expect((await write('POST', '', { ...payload, name: 'mismatch' }, key)).status).toBe(409);
        const distinct = await write('POST', '', payload);
        expect(distinct.status).toBe(201);
        expect(distinct.body.id).not.toBe(a.body.id);
        expect((await write('DELETE', '/' + distinct.body.id + '?configVersion=0')).status).toBe(
          204,
        );
        await db
          .update(projectRules)
          .set({ conditionMet: true })
          .where(eq(projectRules.id, a.body.id));
        const edit = (name: string) => write('PUT', suffix, { name, configVersion: 0 });
        const race = await Promise.all([edit('first'), edit('second')]);
        expect(race.map((r) => r.status).sort()).toEqual([200, 409]);
        const current = race[0].status === 200 ? race[0].body : race[1].body;
        expect(current.configVersion).toBe(1);
        expect((await create()).body.name).toBe(current.name);
        expect((await write('DELETE', suffix + '?configVersion=0')).status).toBe(409);
        const toggleKey = randomUUID();
        const toggle = () => write('PUT', suffix, { configVersion: 1, isEnabled: true }, toggleKey);
        const [x, y] = await Promise.all([toggle(), toggle()]);
        expect([x.status, y.status]).toEqual([200, 200]);
        expect([x.body.configVersion, y.body.configVersion]).toEqual([2, 2]);
        await db
          .delete(userProjects)
          .where(and(eq(userProjects.projectId, projectId), eq(userProjects.userId, ownerId)));
        try {
          expect((await toggle()).status).toBe(403);
        } finally {
          await db.insert(userProjects).values({ projectId, userId: ownerId });
        }
        const deletion = randomUUID();
        expect(
          (await write('DELETE', suffix + '?configVersion=2', undefined, deletion)).status,
        ).toBe(204);
        const mcp = await callTool<{ status: number }>(writer, 'praetor_mutate', {
          method: 'DELETE',
          path: path + suffix,
          query: { configVersion: 2 },
          idempotencyKey: deletion,
        });
        expect(mcp.body.result.structuredContent.status).toBe(204);
        expect((await create()).status).toBe(404);
        expect((await toggle()).status).toBe(404);
      } finally {
        await db
          .delete(rolePermissions)
          .where(
            and(
              eq(rolePermissions.roleId, memberRole),
              inArray(rolePermissions.permission, grants),
            ),
          );
      }
    });

    test('project deletion compares the full cascade and replays the scoped acknowledgement', async () => {
      const id = prefix + '-delete';
      const task = prefix + '-delete-task';
      const entryId = prefix + '-delete-log';
      const path = '/api/projects/' + id;
      const grant = 'projects.manage.delete';
      const read = async () =>
        (await request<{ deleteVersion: string; version: string }>(path, { headers: member })).body;
      const del = (deleteVersion: string, key: string = randomUUID()) =>
        request(path + '?deleteVersion=' + deleteVersion, {
          method: 'DELETE',
          headers: { ...member, 'Idempotency-Key': key },
        });
      await db.insert(rolePermissions).values({ roleId: memberRole, permission: grant });
      try {
        await db.insert(projects).values({ id, name: 'Delete project', clientId });
        await db.insert(userProjects).values({ projectId: id, userId: ownerId });
        const initial = await read();
        await db.insert(tasks).values({ id: task, projectId: id, name: 'Added' });
        expect((await del(initial.deleteVersion)).status).toBe(409);
        const beforeEntry = await read();
        expect(beforeEntry.version).toBe(initial.version);
        await db.insert(timeEntries).values({
          id: entryId,
          projectId: id,
          taskId: task,
          userId: ownerId,
          date: '2026-02-01',
          clientId,
          clientName: 'Client',
          projectName: 'Delete project',
          task: 'Added',
          duration: '1',
        });
        expect((await del(beforeEntry.deleteVersion)).status).toBe(409);
        const old = await read();
        await db.update(timeEntries).set({ duration: '2' }).where(eq(timeEntries.id, entryId));
        expect((await del(old.deleteVersion)).status).toBe(409);
        expect(
          (await db.select().from(timeEntries).where(eq(timeEntries.id, entryId)))[0].duration,
        ).toBe('2.00');
        const { deleteVersion } = await read();
        const key = randomUUID();
        const results = await Promise.all([del(deleteVersion, key), del(deleteVersion, key)]);
        expect(results.map((r) => r.status)).toEqual([204, 204]);
        const replay = await callTool<{ status: number }>(writer, 'praetor_mutate', {
          method: 'DELETE',
          path,
          query: { deleteVersion },
          idempotencyKey: key,
        });
        expect(replay.body.result.structuredContent.status).toBe(204);
        expect(await db.select().from(tasks).where(eq(tasks.id, task))).toHaveLength(0);
        expect(
          await db
            .select()
            .from(auditLogs)
            .where(and(eq(auditLogs.entityId, id), eq(auditLogs.action, 'project.deleted'))),
        ).toHaveLength(1);
        await db
          .delete(rolePermissions)
          .where(
            and(eq(rolePermissions.roleId, memberRole), eq(rolePermissions.permission, grant)),
          );
        expect((await del(deleteVersion, key)).status).toBe(403);
      } finally {
        await db.delete(projects).where(eq(projects.id, id));
        await db
          .delete(rolePermissions)
          .where(
            and(eq(rolePermissions.roleId, memberRole), eq(rolePermissions.permission, grant)),
          );
      }
    });

    test('task metadata intents guard creation, concurrent changes and deletion across REST and MCP', async () => {
      const grants = [
        'projects.tasks.create',
        'projects.tasks.update',
        'projects.tasks.delete',
        'projects.tasks.view',
      ];
      const key = randomUUID();
      const payload = { projectId, name: prefix + '-task-intent', duration: 1.5 };
      type Task = {
        id: string;
        version: string;
        deleteVersion: string;
        name: string;
        isDisabled: boolean;
        duration: number;
      };
      const write = (
        method: 'POST' | 'PUT' | 'DELETE',
        path: string,
        body?: object,
        intent: string = randomUUID(),
      ) =>
        request<Task>('/api/tasks/' + path, {
          method,
          headers: { ...member, 'Idempotency-Key': intent },
          payload: body,
        });
      const create = (k: string = key) => write('POST', '', payload, k);
      await db
        .insert(rolePermissions)
        .values(grants.map((permission) => ({ permission, roleId: memberRole })));
      const ids: string[] = [];
      try {
        const [a, b] = await Promise.all([create(), create()]);
        expect(a.status, JSON.stringify(a.body)).toBe(201);
        const { id, version } = a.body;
        ids.push(id, b.body.id);
        expect(b.body.id).toBe(id);
        expect(version).toMatch(/^[a-f0-9]{32}$/);
        expect(b.body.deleteVersion).toBe(a.body.deleteVersion);
        const distinct = await create(randomUUID());
        ids.push(distinct.body.id);
        expect(distinct.body.id).not.toBe(id);
        const toggleKey = randomUUID();
        const body = { version, isDisabled: true };
        const toggle = () => write('PUT', id, body, toggleKey);
        const [x, y] = await Promise.all([toggle(), toggle()]);
        expect([x.status, y.status]).toEqual([200, 200]);
        expect(x.body.version).toBe(y.body.version);
        expect((await write('PUT', id, { version, name: 'stale', isDisabled: false })).status).toBe(
          409,
        );
        const race = await Promise.all(
          [2.25, 3].map((duration) => write('PUT', id, { version: x.body.version, duration })),
        );
        expect(race.map((r) => r.status).sort()).toEqual([200, 409]);
        const latest = race[0].status === 200 ? race[0].body : race[1].body;
        expect(latest.isDisabled).toBe(true);
        expect((await create()).body.version).toBe(latest.version);
        const replay = await callTool<{ status: number; body: Task }>(writer, 'praetor_mutate', {
          method: 'PUT',
          path: '/api/tasks/' + id,
          body,
          idempotencyKey: toggleKey,
        });
        expect(replay.body.result.structuredContent.body.version).toBe(latest.version);
        const del = (v: string, k: string = randomUUID()) =>
          write('DELETE', id + '?deleteVersion=' + v, undefined, k);
        expect((await del(a.body.deleteVersion)).status).toBe(409);
        const entryId = prefix + '-task-history';
        await db.insert(timeEntries).values({
          id: entryId,
          projectId,
          taskId: id,
          userId: ownerId,
          clientId,
          date: '2026-01-01',
          duration: '1',
          clientName: 'Client',
          projectName: 'Job',
          task: payload.name,
        });
        expect((await del(latest.deleteVersion)).status).toBe(409);
        const current = (await create()).body;
        const deleteKey = randomUUID();
        expect(
          (
            await Promise.all([
              del(current.deleteVersion, deleteKey),
              del(current.deleteVersion, deleteKey),
            ])
          ).map((r) => r.status),
        ).toEqual([204, 204]);
        expect(
          (await db.select().from(timeEntries).where(eq(timeEntries.id, entryId)))[0],
        ).toMatchObject({ taskId: null, task: payload.name, duration: '1.00' });
        expect((await create()).status).toBe(404);
        await db
          .delete(rolePermissions)
          .where(
            and(
              eq(rolePermissions.roleId, memberRole),
              eq(rolePermissions.permission, 'projects.tasks.delete'),
            ),
          );
        expect((await del(current.deleteVersion, deleteKey)).status).toBe(403);
      } finally {
        await db.delete(timeEntries).where(eq(timeEntries.id, prefix + '-task-history'));
        if (ids.length) await db.delete(tasks).where(inArray(tasks.id, ids));
        await db
          .delete(rolePermissions)
          .where(
            and(
              eq(rolePermissions.roleId, memberRole),
              inArray(rolePermissions.permission, grants),
            ),
          );
      }
    });

    test('project edits serialize retries and reject stale transitions across HTTP and MCP', async () => {
      const id = prefix + '-linked-assigned';
      const path = '/api/projects/' + id;
      const grants = ['projects.manage.update', 'projects.manage.transition'];
      const otherSession = secondMemberSession;
      type Snapshot = { version: string; status: string; description: string | null };
      const read = async () => (await request<Snapshot>(path, { headers: member })).body;
      const write = (payload: object, key: string = randomUUID(), headers = member) =>
        request<Snapshot>(path, {
          method: 'PUT',
          headers: { ...headers, 'Idempotency-Key': key },
          payload,
        });
      const changeGrants = async (enable: boolean) => {
        if (enable)
          await db
            .insert(rolePermissions)
            .values(grants.map((permission) => ({ roleId: memberRole, permission })));
        else
          await db
            .delete(rolePermissions)
            .where(
              and(
                eq(rolePermissions.roleId, memberRole),
                inArray(rolePermissions.permission, grants),
              ),
            );
      };
      const original = await read();
      expect(original.version).toMatch(/^[a-f0-9]{32}$/);
      await changeGrants(true);
      try {
        const key = randomUUID();
        const pause = { version: original.version, status: 'in_pausa' };
        // An unrelated project update must not invalidate this editor.
        await db
          .update(projects)
          .set({ description: 'independent' })
          .where(eq(projects.id, prefix + '-linked-one'));
        expect((await write({ description: 'missing version' })).status).toBe(400);
        const [first, retry] = await Promise.all([
          write(pause, key),
          write(pause, key, otherSession),
        ]);
        expect([first.status, retry.status]).toEqual([200, 200]);
        expect(first.body.version).not.toBe(original.version);
        expect(retry.body.version).toBe(first.body.version);
        expect(
          await db
            .select()
            .from(auditLogs)
            .where(and(eq(auditLogs.entityId, id), eq(auditLogs.action, 'project.updated'))),
        ).toHaveLength(1);
        expect((await write({ ...pause, status: 'in_corso' }, key)).status).toBe(409);
        expect((await write({ ...pause, status: 'in_corso', description: 'stale' })).status).toBe(
          409,
        );
        expect((await read()).status).toBe('in_pausa');
        const edit = { version: first.body.version, description: 'current' };
        const results = await Promise.all([write(edit), write({ ...edit, description: 'other' })]);
        expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
        const current = await read();
        expect(current.status).toBe('in_pausa');
        const replay = await callTool<{ status: number; body: Snapshot }>(
          writer,
          'praetor_mutate',
          { path, method: 'PUT', body: pause, idempotencyKey: key },
        );
        expect(replay.body.result.structuredContent.status).toBe(200);
        expect(replay.body.result.structuredContent.body.version).toBe(current.version);
        const invalidKey = randomUUID();
        expect(
          (
            await write(
              { version: current.version, startDate: '2026-05-02', endDate: '2026-05-01' },
              invalidKey,
            )
          ).status,
        ).toBe(400);
        expect(
          await db.select().from(mutationReceipts).where(eq(mutationReceipts.key, invalidKey)),
        ).toHaveLength(0);
        expect((await read()).version).toBe(current.version);
        const toggle = await write({ version: current.version, isDisabled: true });
        expect(toggle.status).toBe(200);
        expect((await write({ version: current.version, isDisabled: false })).status).toBe(409);
        await changeGrants(false);
        expect((await write(pause, key)).status).toBe(403);
      } finally {
        await changeGrants(false);
        await db
          .update(projects)
          .set({ status: 'da_fare', description: null, isDisabled: false })
          .where(eq(projects.id, id));
        await db
          .update(projects)
          .set({ description: null })
          .where(eq(projects.id, prefix + '-linked-one'));
      }
    });

    test('invoice lines retain caller order across reads and replacements', async () => {
      const id = prefix + '-lines';
      const lines = ['z', 'a', 'm'].map((name) => ({
        id: id + name,
        productId: null,
        description: name,
        unitOfMeasure: 'unit' as const,
        quantity: 1,
        unitPrice: 0.35,
        discount: 0,
        taxRate: 90,
        durationMonths: 1,
        durationUnit: 'months' as const,
      }));
      try {
        await db.insert(clients).values({ id, name: id });
        await db.insert(invoices).values({
          id,
          clientId: id,
          clientName: id,
          issueDate: '2026-01-01',
          dueDate: '2026-01-05',
        });
        for (const items of [lines, [...lines].reverse()]) {
          if (items === lines) await invoicesRepo.insertItems(id, items);
          else await invoicesRepo.replaceItems(id, items);
          const expected = items.map((item) => item.id);
          expect((await invoicesRepo.findItemsForInvoice(id)).map((item) => item.id)).toEqual(
            expected,
          );
          expect(
            (await invoicesRepo.listAllWithItems())
              .find((row) => row.id === id)
              ?.items.map((item) => item.id),
          ).toEqual(expected);
        }
      } finally {
        await db.delete(invoices).where(eq(invoices.id, id));
        await db.delete(clients).where(eq(clients.id, id));
      }
    });

    test('customer documents serialize intents, reject stale editors and preserve replacements', async () => {
      const grants = [
        'accounting.clients_orders.create',
        'accounting.clients_orders.update',
        'accounting.clients_orders.delete',
        'accounting.clients_orders.history',
        'accounting.clients_orders.restore',
        'accounting.clients_orders.accept',
        'accounting.clients_invoices.view',
        'accounting.clients_invoices.create',
        'accounting.clients_invoices.update',
        'accounting.clients_invoices.delete',
        'accounting.clients_invoices.payment',
        'accounting.clients_invoices.transition',
      ];
      const client = prefix + '-doc';
      const session = secondMemberSession;
      type Doc = { id: string; version: string; discount?: number; amountPaid?: number };
      try {
        await db
          .insert(rolePermissions)
          .values(grants.map((permission) => ({ roleId: memberRole, permission })));
        await db.insert(clients).values({ id: client, name: client });
        await db.insert(products).values({ id: client, name: client, productCode: client });
        for (const order of [true, false]) {
          const path = order ? '/api/clients-orders' : '/api/invoices';
          const line = { quantity: 1, unitPrice: 100 };
          const data = {
            clientId: client,
            clientName: client,
            ...(order
              ? { items: [{ ...line, productId: client, productName: client }], discount: 10 }
              : {
                  issueDate: '2026-01-01',
                  dueDate: '2026-01-05',
                  items: [{ ...line, description: client, unitOfMeasure: 'unit' }],
                }),
          };
          const key = randomUUID();
          const send = (headers: Record<string, string>, k: string = key) =>
            request<Doc>(path, {
              method: 'POST',
              payload: data,
              headers: { ...headers, 'idempotency-key': k },
            });
          const [first, second] = await Promise.all([send(member), send(session)]);
          expect([first.status, second.status], JSON.stringify(first.body)).toEqual([201, 201]);
          expect(first.body.version).toBeTruthy();
          expect(second.body.id).toBe(first.body.id);
          expect((await send(member)).body.id).toBe(first.body.id);
          const independent = await send(session, randomUUID());
          expect(independent.status).toBe(201);
          expect(independent.body.id).not.toBe(first.body.id);
          if (!order) {
            type Draft = Doc & { items: invoicesRepo.InvoiceItem[] };
            const listDraft = async () => {
              const draft = (await request<Draft[]>(path, { headers: member })).body.find(
                (row) => row.id === independent.body.id,
              );
              if (!draft) throw new Error('Missing invoice after save');
              return draft;
            };
            const saveLines = (version: string, items: object[]) =>
              request<Draft>(path + '/' + independent.body.id + '?expectedVersion=' + version, {
                method: 'PUT',
                headers: { ...session, 'idempotency-key': randomUUID() },
                payload: { items },
              });
            const items = ['Z', 'A', 'M'].map((description, index) => ({
              description,
              unitOfMeasure: 'unit',
              quantity: 1,
              unitPrice: index ? 1 : 0.35,
              taxRate: index ? 0 : 90,
            }));
            const saved = await saveLines(independent.body.version, items);
            expect(saved.status).toBe(200);
            expect(saved.body).toMatchObject({ subtotal: 2.35, taxTotal: 0.32, total: 2.67 });
            // Simulate an existing draft calculated before the half-cent correction.
            await db
              .update(invoices)
              .set({ taxTotal: '0.31', total: '2.66' })
              .where(eq(invoices.id, independent.body.id));
            for (let attempt = 0; attempt < 2; attempt++) {
              const draft = await listDraft();
              expect(draft.items.map((item) => item.description)).toEqual(['Z', 'A', 'M']);
              const result = await saveLines(draft.version, draft.items);
              expect(result.status).toBe(200);
              expect(result.body).toMatchObject({ subtotal: 2.35, taxTotal: 0.31, total: 2.66 });
              expect(result.body.items).toEqual(draft.items);
            }
            const draft = await listDraft();
            const concurrent = await Promise.all([
              saveLines(draft.version, draft.items),
              saveLines(draft.version, [...draft.items].reverse()),
            ]);
            expect(concurrent.map((result) => result.status).sort()).toEqual([200, 409]);
            const finalDraft = await listDraft();
            expect(finalDraft).toMatchObject({ taxTotal: 0.31, total: 2.66 });
            expect(concurrent.find((result) => result.status === 200)?.body).toEqual(finalDraft);
          }
          const url = path + '/' + first.body.id;
          const versioned = url + '?expectedVersion=' + first.body.version;
          // A rejected write must release its connection before auditing (also with PG_POOL_MAX=1).
          const collision = await request(versioned, {
            method: 'PUT',
            headers: { ...member, 'idempotency-key': randomUUID() },
            payload: { id: independent.body.id },
          });
          expect(collision.status).toBe(409);
          const conflicts = await db
            .select()
            .from(auditLogs)
            .where(
              and(
                eq(auditLogs.entityId, first.body.id),
                eq(
                  auditLogs.action,
                  order ? 'client_order.update.conflict' : 'invoice.update.conflict',
                ),
              ),
            );
          expect(conflicts).toHaveLength(1);
          const change = order ? { discount: 18 } : { amountPaid: 70 };
          const editKey = randomUUID();
          expect(
            (
              await request(url, {
                method: 'PUT',
                headers: { ...member, 'idempotency-key': editKey },
                payload: change,
              })
            ).status,
          ).toBe(400);
          const invalid = order ? { discount: 101 } : { amountPaid: 101 };
          expect(
            (
              await request(versioned, {
                method: 'PUT',
                headers: { ...member, 'idempotency-key': editKey },
                payload: invalid,
              })
            ).status,
          ).toBe(400);
          const update = await request<Doc>(versioned, {
            method: 'PUT',
            headers: { ...member, 'idempotency-key': editKey },
            payload: change,
          });
          expect(update.status, JSON.stringify(update.body)).toBe(200);
          expect(
            (
              await request(versioned, {
                method: 'PUT',
                headers: { ...member, 'idempotency-key': editKey },
                payload: { notes: 'different' },
              })
            ).status,
          ).toBe(409);
          const retry = await callTool(writer, 'praetor_mutate', {
            method: 'PUT',
            path: url,
            query: { expectedVersion: first.body.version },
            idempotencyKey: editKey,
            body: change,
          });
          expect(retry.body.result.structuredContent.status).toBe(200);
          expect(
            (
              await request(versioned, {
                method: 'PUT',
                headers: session,
                payload: { ...data, notes: 'old' },
              })
            ).status,
          ).toBe(409);
          expect((await request(versioned, { method: 'DELETE', headers: session })).status).toBe(
            409,
          );
          expect(
            (await request<Doc[]>(path, { headers: member })).body.find(
              (d) => d.id === first.body.id,
            ),
          ).toMatchObject(change);
          let version = update.body.version;
          if (order) {
            const history = () => request<{ id: string }[]>(url + '/versions', { headers: member });
            const versions = await history();
            expect(versions.body).toHaveLength(1);
            const restoreKey = randomUUID();
            const restore = () =>
              request<Doc>(
                url +
                  '/versions/' +
                  versions.body[0].id +
                  '/restore?expectedVersion=' +
                  update.body.version,
                { method: 'POST', headers: { ...member, 'idempotency-key': restoreKey } },
              );
            const restored = await restore();
            expect(restored.status).toBe(200);
            expect((await restore()).body.version).toBe(restored.body.version);
            expect((await history()).body).toHaveLength(2);
            version = restored.body.version;
          }
          const deletion = randomUUID();
          const remove = () =>
            request(url + '?expectedVersion=' + version, {
              method: 'DELETE',
              headers: { ...member, 'idempotency-key': deletion },
            });
          expect((await remove()).status).toBe(204);
          const replacement = await request<Doc>(path, {
            method: 'POST',
            headers: session,
            payload: { ...data, id: first.body.id },
          });
          expect(replacement.status).toBe(201);
          expect((await remove()).status).toBe(204);
          expect((await send(member)).status).toBe(409);
          const race = (payload: object) =>
            request(url + '?expectedVersion=' + replacement.body.version, {
              method: 'PUT',
              headers: { ...session, 'idempotency-key': randomUUID() },
              payload,
            });
          const results = await Promise.all([
            race(order ? { status: 'confirmed' } : { status: 'paid', amountPaid: 100 }),
            race({ notes: 'different' }),
          ]);
          expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
        }
      } finally {
        await db.delete(invoices).where(eq(invoices.clientId, client));
        await db.delete(sales).where(eq(sales.clientId, client));
        await db.delete(products).where(eq(products.id, client));
        await db.delete(clients).where(eq(clients.id, client));
        await db
          .delete(rolePermissions)
          .where(
            and(
              eq(rolePermissions.roleId, memberRole),
              inArray(rolePermissions.permission, grants),
            ),
          );
      }
    });

    test('RIL intents protect autosave and reset across sessions and MCP', async () => {
      const path = '/api/ril-drafts/2026-08';
      const rows = {
        '4': { entrance: '08:00', exit: '17:00', notes: 'alpha', transfer: '', code: '' },
      };
      const key = randomUUID();
      const save = (headers: typeof member, id = key, version = 'empty') =>
        request<{ version: string }>(path, {
          method: 'PUT',
          headers: { ...headers, 'idempotency-key': id },
          payload: { rows, version },
        });
      const [a, b] = await Promise.all([save(member), save(secondMemberSession)]);
      expect([a.status, b.status]).toEqual([200, 200]);
      expect(a.body.version).toBeTruthy();
      expect(a.body.version).toBe(b.body.version);
      expect((await save(member, randomUUID())).status).toBe(409);
      const resetKey = randomUUID();
      const reset = (version: string) =>
        request(path + '?version=' + version, {
          method: 'DELETE',
          headers: { ...member, 'idempotency-key': resetKey },
        });
      expect((await reset('empty')).status).toBe(409);
      expect((await reset(a.body.version)).status).toBe(204);
      expect((await save(secondMemberSession, randomUUID())).status).toBe(409);
      expect((await save(member)).status).toBe(409);
      const cleared = await request<{ version: string }>(path, { headers: member });
      expect(cleared.body.version).not.toBe('empty');
      const next = {
        method: 'PUT',
        path,
        body: { rows, version: cleared.body.version },
        idempotencyKey: randomUUID(),
      };
      for (let attempt = 0; attempt < 2; attempt++) {
        expect(
          (await callTool(writer, 'praetor_mutate', next)).body.result.structuredContent,
        ).toMatchObject({ status: 200, body: { rows } });
      }
      expect((await reset(a.body.version)).status).toBe(204);
      expect((await request(path, { headers: member })).body).toMatchObject({ rows });
    });
    test('entry intents serialize retries, preserve distinct rows and reject stale deletes', async () => {
      const key = randomUUID();
      const create = (session: typeof member, intent = key, duration = 2) =>
        request<EntryResponse>('/api/entries', {
          method: 'POST',
          headers: { ...session, 'idempotency-key': intent },
          payload: { ...entry, taskId, duration },
        });
      const [first, retry, other] = await Promise.all([
        create(member),
        create(secondMemberSession),
        create(member, randomUUID()),
      ]);
      expect([first.status, retry.status, other.status]).toEqual([201, 201, 201]);
      expect(retry.body.id).toBe(first.body.id);
      expect(other.body.id).not.toBe(first.body.id);
      expect((await create(member, key, 4)).status).toBe(409);
      const url = '/api/entries/' + first.body.id;
      const editKey = randomUUID();
      const edit = (intent: string) =>
        request<EntryResponse>(url, {
          method: 'PUT',
          headers: { ...secondMemberSession, 'idempotency-key': intent },
          payload: { version: 1, notes: 'edited' },
        });
      expect((await edit(editKey)).body.version).toBe(2);
      expect((await edit(editKey)).body.version).toBe(2);
      expect((await edit(randomUUID())).status).toBe(409);
      expect((await create(member)).body.version).toBe(2);
      const permission = 'timesheets.tracker.delete';
      await db.insert(rolePermissions).values({ roleId: memberRole, permission });
      try {
        const headers = { ...member, 'idempotency-key': randomUUID() };
        const remove = (version: number) =>
          request(url + '?version=' + version, { method: 'DELETE', headers });
        expect((await remove(1)).status).toBe(409);
        expect((await remove(2)).status).toBe(204);
        expect((await remove(2)).status).toBe(204);
        expect((await create(secondMemberSession)).status).toBe(404);
        expect(
          await db.select().from(timeEntries).where(eq(timeEntries.id, first.body.id)),
        ).toHaveLength(0);
      } finally {
        await db
          .delete(rolePermissions)
          .where(
            and(eq(rolePermissions.roleId, memberRole), eq(rolePermissions.permission, permission)),
          );
        await db.delete(timeEntries).where(eq(timeEntries.id, other.body.id));
      }
    });

    test('entry MCP retries share the REST receipt and keep per-item outcomes', async () => {
      const key = randomUUID();
      const item = { ...entry, taskId, idempotencyKey: key };
      const first = await callTool<{ entry: EntryResponse }>(
        writer,
        'praetor_create_time_entry',
        item,
      );
      const row = first.body.result.structuredContent.entry;
      try {
        expect(row.id).toBeTruthy();
        const batch = await callTool<{
          results: { success: boolean; entry?: EntryResponse; error?: string }[];
        }>(writer, 'praetor_bulk_create_time_entries', {
          entries: [{ ...item, duration: 1 }, item],
        });
        expect(batch.body.result.structuredContent.results).toMatchObject([
          { success: false, error: 'Idempotency-Key already used for another operation' },
          { success: true, entry: { id: row.id } },
        ]);
        const replay = await callTool(writer, 'praetor_mutate', {
          path: '/api/entries',
          method: 'POST',
          body: { ...entry, taskId },
          idempotencyKey: key,
        });
        expect(replay.body.result.structuredContent).toMatchObject({
          status: 201,
          body: { id: row.id },
        });
        const patch = { id: row.id, version: 1, notes: 'changed', idempotencyKey: randomUUID() };
        const update = await callTool(writer, 'praetor_update_time_entry', patch);
        expect(update.body.result.structuredContent).toMatchObject({ entry: { version: 2 } });
        const again = await callTool(writer, 'praetor_bulk_update_time_entries', {
          entries: [patch],
        });
        expect(again.body.result.structuredContent).toMatchObject({
          results: [{ success: true, entry: { id: row.id, version: 2 } }],
        });
        await db
          .delete(userTasks)
          .where(and(eq(userTasks.userId, ownerId), eq(userTasks.taskId, taskId)));
        const denied = await callTool(writer, 'praetor_create_time_entry', item);
        expect(denied.body.result.isError).toBe(true);
      } finally {
        await db
          .insert(userTasks)
          .values({ userId: ownerId, taskId, assignmentSource: 'manual' })
          .onConflictDoNothing();
        await db.delete(timeEntries).where(eq(timeEntries.id, row.id));
      }
    });
    test('read-all retries across sessions and MCP preserve later deliveries', async () => {
      const path = '/api/notifications/read-all';
      const key = randomUUID();
      const session = secondMemberSession;
      const put = (headers: Record<string, string>, id: string = key) =>
        request(path, {
          method: 'PUT',
          headers: { ...headers, 'idempotency-key': id },
        });
      const deliver = (id: string) =>
        db.insert(notifications).values({ id, userId: ownerId, type: 'test', title: 'test' });
      const unread = async (id: string) =>
        (await db.select().from(notifications).where(eq(notifications.id, id)))[0]?.isRead ===
        false;
      const first = randomUUID();
      const later = randomUUID();
      try {
        await deliver(first);
        const responses = await Promise.all([put(member), put(session)]);
        expect(responses.map((r) => r.status)).toEqual([200, 200]);
        expect(await unread(first)).toBe(false);
        await deliver(later);
        expect((await put(session)).status).toBe(200);
        expect(await unread(later)).toBe(true);
        const args = { idempotencyKey: key };
        const tool = 'praetor_mark_all_notifications_read';
        expect((await callTool(writer, tool, args)).body.result.structuredContent.status).toBe(200);
        expect(
          (await callTool(writer, 'praetor_mutate', { ...args, path, method: 'PUT' })).body.result
            .structuredContent.status,
        ).toBe(200);
        expect(
          (
            await callTool(writer, 'praetor_bulk_mutate', {
              requests: [{ ...args, path, method: 'PUT' }],
            })
          ).body.result.structuredContent,
        ).toMatchObject({ summary: { succeeded: 1, failed: 0 } });
        expect((await callTool(reader, tool, args)).body.result.isError).toBe(true);
        expect((await put(member, 'invalid')).status).toBe(400);
        expect(await unread(later)).toBe(true);
        expect((await put(member, randomUUID())).status).toBe(200);
        expect(await unread(later)).toBe(false);
      } finally {
        await db.delete(notifications).where(inArray(notifications.id, [first, later]));
      }
      await db
        .delete(userRoles)
        .where(and(eq(userRoles.userId, ownerId), eq(userRoles.roleId, memberRole)));
      try {
        expect((await put(session)).status).toBe(403);
        expect(
          (await callTool(writer, 'praetor_mark_all_notifications_read', { idempotencyKey: key }))
            .status,
        ).toBe(403);
      } finally {
        await db.insert(userRoles).values({ userId: ownerId, roleId: memberRole });
      }
    });

    test('HR edits preserve independent fields and historical rates after retries', async () => {
      const id = prefix + '-hr';
      const grants = [
        'hr.external.view',
        'hr.external.update',
        'hr.costs_all.view',
        'hr.costs_all.update',
      ];
      const baseline = [{ effectiveFrom: null, costPerHour: 25 }];
      const calendar = [...baseline, { effectiveFrom: '2025-01-01', costPerHour: 77 }];
      const edit = (payload: object, key: string = randomUUID()) =>
        request('/api/users/' + id, {
          method: 'PUT',
          headers: { ...member, 'idempotency-key': key },
          payload,
        });
      const historical = async () =>
        (await db.select().from(timeEntries).where(eq(timeEntries.id, id)))[0];
      await db
        .insert(rolePermissions)
        .values(grants.map((permission) => ({ roleId: memberRole, permission })));
      try {
        await db.insert(users).values({
          id,
          username: id,
          name: 'HR fixture',
          employeeType: 'external',
          avatarInitials: 'HR',
          role: memberRole,
          costPerHour: '25.00',
        });
        await db.insert(timeEntries).values({
          id,
          userId: id,
          clientId,
          projectId,
          clientName: 'Client',
          projectName: 'Project',
          task: 'Task',
          date: '2025-01-02',
          duration: '2',
          hourlyCost: '25',
        });
        const key = randomUUID();
        const first = {
          phone: '777',
          expectedHr: { phone: null },
          hourlyCostPeriods: calendar,
          expectedHourlyCostPeriods: baseline,
        };
        expect(
          (await Promise.all([edit(first, key), edit(first, key)])).map((r) => r.status),
        ).toEqual([200, 200]);
        expect(await historical()).toMatchObject({ hourlyCost: '77.00', version: 2 });
        expect((await edit({ notes: 'draft', expectedHr: { notes: null } })).status).toBe(200);
        const staleKey = randomUUID();
        expect(
          (
            await edit(
              {
                hourlyCostPeriods: baseline,
                expectedHourlyCostPeriods: baseline,
                notes: 'lost',
                expectedHr: { notes: 'draft' },
              },
              staleKey,
            )
          ).status,
        ).toBe(409);
        expect(
          await db.select().from(mutationReceipts).where(eq(mutationReceipts.key, staleKey)),
        ).toHaveLength(0);
        const race = await Promise.all(
          ['888', '999'].map((phone) => edit({ phone, expectedHr: { phone: '777' } })),
        );
        expect(race.map((r) => r.status).sort()).toEqual([200, 409]);
        expect((await edit(first, key)).status).toBe(200);
        const [row] = await db.select().from(users).where(eq(users.id, id));
        expect(row.notes).toBe('draft');
        expect(['888', '999']).toContain(row.phone ?? '');
        expect(await historical()).toMatchObject({ hourlyCost: '77.00', version: 2 });
        expect(
          await db
            .select()
            .from(auditLogs)
            .where(and(eq(auditLogs.entityId, id), eq(auditLogs.action, 'user.updated'))),
        ).toHaveLength(3);
        const dateKey = randomUUID();
        const june = { hireDate: '2025-06-01', expectedHr: { hireDate: null } };
        expect((await edit(june, dateKey)).status).toBe(200);
        expect(
          (
            await edit({
              hireDate: '2025-01-01',
              terminationDate: '2025-03-01',
              expectedHr: { hireDate: '2025-06-01', terminationDate: null },
            })
          ).status,
        ).toBe(200);
        const replay = await edit(june, dateKey);
        expect(replay.status).toBe(200);
        expect(replay.body).toMatchObject({
          hireDate: '2025-01-01',
          terminationDate: '2025-03-01',
        });
      } finally {
        await db.delete(users).where(eq(users.id, id));
        await db
          .delete(rolePermissions)
          .where(
            and(
              eq(rolePermissions.roleId, memberRole),
              inArray(rolePermissions.permission, grants),
            ),
          );
      }
    }, 30000);

    test('competence center intents, independent edits, stale rosters and deletion across HTTP and MCP', async () => {
      const grants = [
        'hr.work_units_all.view',
        'hr.work_units_all.create',
        'hr.work_units_all.update',
        'hr.work_units_all.delete',
        'hr.work_units.assign',
        'hr.work_units.update',
      ];
      const root = '/api/work-units';
      const payload = { name: prefix, managerIds: [ownerId] };
      type Center = {
        id: string;
        name: string;
        detailsVersion: string;
        version: string;
        members: { id: string }[];
      };
      const headers = (key: string = randomUUID()) => ({ ...member, 'idempotency-key': key });
      const create = (key: string) =>
        request<Center>(root, { method: 'POST', headers: headers(key), payload });
      await db
        .insert(rolePermissions)
        .values(grants.map((permission) => ({ roleId: memberRole, permission })));
      try {
        const key = randomUUID();
        const [first, copy] = await Promise.all([create(key), create(key)]);
        expect([first.status, copy.status]).toEqual([201, 201]);
        const original = first.body;
        expect(copy.body.id).toBe(original.id);
        const other = await create(randomUUID());
        expect(other.status).toBe(201);
        expect(other.body.id).not.toBe(original.id);
        const distinct = await Promise.all(
          ['one', 'two'].map((description) =>
            request(root + '/' + other.body.id, {
              method: 'PUT',
              headers: headers(),
              payload: { description, expectedDetailsVersion: other.body.detailsVersion },
            }),
          ),
        );
        expect(distinct.map((r) => r.status).sort()).toEqual([200, 409]);
        const path = root + '/' + original.id;
        const put = (body: object, k: string = randomUUID()) =>
          request<Center>(path, { method: 'PUT', headers: headers(k), payload: body });
        const rename = {
          name: prefix + ' edited',
          expectedDetailsVersion: original.detailsVersion,
        };
        expect((await put({ name: prefix })).status).toBe(400);
        expect((await put(rename, key)).status).toBe(409);
        const editKey = randomUUID();
        const renamed = await put(rename, editKey);
        expect(renamed.status).toBe(200);
        expect((await put({ ...rename, name: prefix, description: 'late' })).status).toBe(409);
        const usersPath = path + '/users';
        const roster = { expectedUserIds: [ownerId], userIds: [] };
        const rosterKey = randomUUID();
        const members = (body: object, k: string = randomUUID()) =>
          request(usersPath, { method: 'POST', headers: headers(k), payload: body });
        const race = await Promise.all([members(roster, rosterKey), members(roster, rosterKey)]);
        expect(race.map((r) => r.status)).toEqual([200, 200]);
        expect((await members(roster)).status).toBe(409);
        expect(
          (
            await put({
              managerIds: [ownerId, reviewerId],
              expectedManagerIds: [ownerId],
              expectedUserIds: [ownerId],
            })
          ).status,
        ).toBe(409);
        const managers = await put({
          managerIds: [ownerId, reviewerId],
          expectedManagerIds: [ownerId],
          expectedUserIds: [],
        });
        expect(managers.body.members.map((m) => m.id)).toEqual([reviewerId]);
        const badKey = randomUUID();
        expect(
          (await members({ userIds: ['missing'], expectedUserIds: [reviewerId] }, badKey)).status,
        ).toBe(400);
        expect(
          await db.select().from(mutationReceipts).where(eq(mutationReceipts.key, badKey)),
        ).toHaveLength(0);
        const latest = await put({
          description: 'note',
          expectedDetailsVersion: renamed.body.detailsVersion,
        });
        expect(latest.body.members.map((m) => m.id)).toEqual([reviewerId]);
        const mcp = await callTool<{ status: number; body: Center }>(writer, 'praetor_mutate', {
          method: 'PUT',
          path,
          body: rename,
          idempotencyKey: editKey,
        });
        expect(mcp.body.result.structuredContent.status).toBe(200);
        expect(mcp.body.result.structuredContent.body.version).toBe(latest.body.version);
        await db
          .delete(rolePermissions)
          .where(
            and(
              eq(rolePermissions.roleId, memberRole),
              eq(rolePermissions.permission, 'hr.work_units_all.view'),
            ),
          );
        expect((await put(rename, editKey)).status).toBe(403);
        const remove = (version: string, k: string = randomUUID()) =>
          request(path + '?expectedVersion=' + version, { method: 'DELETE', headers: headers(k) });
        expect((await remove(renamed.body.version)).status).toBe(409);
        const deleteKey = randomUUID();
        expect((await remove(latest.body.version, deleteKey)).status).toBe(204);
        expect((await remove(latest.body.version, deleteKey)).status).toBe(204);
        expect((await create(key)).status).toBe(404);
        const events = await db.select().from(auditLogs).where(eq(auditLogs.entityId, original.id));
        for (const action of [
          'work_unit.created',
          'work_unit.users_updated',
          'work_unit.deleted',
        ]) {
          expect(events.filter((e) => e.action === action)).toHaveLength(1);
        }
        await db
          .delete(rolePermissions)
          .where(
            and(
              eq(rolePermissions.roleId, memberRole),
              eq(rolePermissions.permission, 'hr.work_units_all.delete'),
            ),
          );
        expect((await remove(latest.body.version, deleteKey)).status).toBe(403);
      } finally {
        await db.delete(workUnits).where(inArray(workUnits.name, [prefix, prefix + ' edited']));
        await db
          .delete(rolePermissions)
          .where(
            and(
              eq(rolePermissions.roleId, memberRole),
              inArray(rolePermissions.permission, grants),
            ),
          );
      }
    }, 30_000);

    test('a full MCP token with user administration cannot read or replace another user’s assignments', async () => {
      const path = `/api/users/${ownerId}/assignments`;
      const read = await callTool(denied, 'praetor_retrieve', { path });
      expect(read.body.result.structuredContent.status).toBe(403);
      const write = await callTool(denied, 'praetor_mutate', {
        method: 'POST',
        path,
        body: { taskIds: [] },
      });
      expect(write.body.result.structuredContent.status).toBe(403);
    });

    test('channel intents serialize, preserve intervening edits and never recreate deleted channels', async () => {
      const path = '/api/sales/quote-communication-channels';
      const grants = [
        'sales.client_quotes.channels',
        'sales.client_quotes.create',
        'sales.client_quotes.delete',
      ];
      const key = randomUUID();
      const name = prefix + '-channel';
      const updatedName = name + '-edited';
      const headers = { ...member, 'idempotency-key': key };
      type Channel = { id: string; updatedAt: number; name: string };
      const create = (h = headers) =>
        request<Channel>(path, { method: 'POST', headers: h, payload: { name } });
      try {
        await db
          .insert(rolePermissions)
          .values(grants.map((permission) => ({ roleId: memberRole, permission })));
        const [first, retry] = await Promise.all([create(), create()]);
        expect([first.status, retry.status]).toEqual([201, 201]);
        expect(retry.body.id).toBe(first.body.id);
        const target = path + '/' + first.body.id;
        const noVersion = { ...member, 'idempotency-key': randomUUID() };
        expect(
          (
            await request(target, {
              method: 'PUT',
              headers: noVersion,
              payload: { name: updatedName },
            })
          ).status,
        ).toBe(400);
        expect((await request(target, { method: 'DELETE', headers: noVersion })).status).toBe(400);
        const edit = (k: string, icon: string) =>
          request<Channel>(target, {
            method: 'PUT',
            headers: { ...member, 'idempotency-key': k },
            payload: { name: updatedName, icon, updatedAt: first.body.updatedAt },
          });
        expect((await edit(key, 'phone')).status).toBe(409);
        const intents = [
          { id: randomUUID(), icon: 'phone' },
          { id: randomUUID(), icon: 'video' },
        ];
        const edits = await Promise.all(intents.map((intent) => edit(intent.id, intent.icon)));
        expect(edits.map((r) => r.status).sort()).toEqual([200, 409]);
        const index = edits.findIndex((r) => r.status === 200);
        const changed = edits[index];
        const winner = intents[index];
        expect((await edit(winner.id, winner.icon)).body.updatedAt).toBe(changed.body.updatedAt);
        expect((await edit(randomUUID(), 'globe')).status).toBe(409);
        const replay = await callTool(writer, 'praetor_mutate', {
          method: 'POST',
          path,
          body: { name },
          idempotencyKey: key,
        });
        expect(replay.body.result.structuredContent).toMatchObject({
          status: 201,
          body: { name: updatedName, id: first.body.id },
        });
        const deleteKey = randomUUID();
        const remove = (updatedAt: number) =>
          request(target + '?updatedAt=' + updatedAt, {
            headers: { ...member, 'idempotency-key': deleteKey },
            method: 'DELETE',
          });
        expect((await remove(first.body.updatedAt)).status).toBe(409);
        expect((await remove(changed.body.updatedAt)).status).toBe(204);
        expect((await remove(changed.body.updatedAt)).status).toBe(204);
        expect((await create()).status).toBe(404);
        const distinct = await create({ ...member, 'idempotency-key': randomUUID() });
        expect(distinct.status).toBe(201);
        expect(distinct.body.id).not.toBe(first.body.id);
        await db
          .delete(rolePermissions)
          .where(
            and(eq(rolePermissions.roleId, memberRole), eq(rolePermissions.permission, grants[0])),
          );
        expect((await create()).status).toBe(403);
      } finally {
        await db
          .delete(quoteCommunicationChannels)
          .where(inArray(quoteCommunicationChannels.name, [name, updatedName]));
        await db
          .delete(rolePermissions)
          .where(
            and(
              eq(rolePermissions.roleId, memberRole),
              inArray(rolePermissions.permission, grants),
            ),
          );
      }
    });

    test('daily product types use the existing HTTP and MCP catalog permissions', async () => {
      const path = '/api/products/internal-types';
      const body = { name: prefix + ' Daily', costUnit: 'days' };
      const write = async (token: string) =>
        (
          await callTool<{ status: number; body: { id: string } }>(token, 'praetor_mutate', {
            method: 'POST',
            path,
            body,
          })
        ).body.result;
      const grants = ['catalog.internal_listing.create', 'catalog.internal_listing.classify'];
      try {
        expect(
          (await request(path, { method: 'POST', headers: member, payload: body })).status,
        ).toBe(403);
        await db.insert(rolePermissions).values({ roleId: memberRole, permission: grants[0] });
        expect((await write(writer)).structuredContent.status).toBe(403);
        await db.insert(rolePermissions).values({ roleId: memberRole, permission: grants[1] });
        expect((await write(reader)).isError).toBe(true);
        expect((await write(writer)).structuredContent).toMatchObject({ status: 201, body });
      } finally {
        await db.delete(productTypes).where(eq(productTypes.name, body.name));
        await db
          .delete(rolePermissions)
          .where(
            and(
              eq(rolePermissions.roleId, memberRole),
              inArray(rolePermissions.permission, grants),
            ),
          );
      }
    });

    test('product intents survive session and MCP retries and reject stale classification edits', async () => {
      const grants = ['view', 'create', 'update', 'delete', 'classify'].map(
        (x) => 'catalog.internal_listing.' + x,
      );
      const session = secondMemberSession;
      const p = '/api/products',
        t = p + '/internal-types',
        c = p + '/internal-categories',
        s = p + '/internal-subcategories';
      const type = prefix + '-custom',
        category = prefix + '-category',
        name = prefix + '-item';
      type Entry = {
        id: string;
        name: string;
        version: string;
        costUnit: string;
        costo: number;
        subcategory?: string;
      };
      const send = (
        method: 'POST' | 'PUT' | 'DELETE',
        url: string,
        key: string,
        payload?: object,
        headers = member,
      ) =>
        request<Entry>(url, { method, headers: { ...headers, 'idempotency-key': key }, payload });
      const create = async (path: string, body: object) => {
        const key = randomUUID();
        const [a, b] = await Promise.all([
          send('POST', path, key, body),
          send('POST', path, key, body, session),
        ]);
        expect([a.status, b.status]).toEqual([201, 201]);
        expect(a.body).toEqual(b.body);
        expect(a.body.version).toBeString();
        return a.body;
      };
      const update = async (path: string, row: Entry, body: object) => {
        const url = path + '?expectedVersion=' + row.version,
          key = randomUUID();
        const first = await send('PUT', url, key, body);
        expect(first.status).toBe(200);
        const retry = await callTool(writer, 'praetor_mutate', {
          method: 'PUT',
          path,
          query: { expectedVersion: row.version },
          body,
          idempotencyKey: key,
        });
        expect(retry.body.result.structuredContent).toMatchObject({
          status: 200,
          body: first.body,
        });
        expect((await send('PUT', url, randomUUID(), body)).status).toBe(409);
        return first.body;
      };
      const remove = async (path: string, row: Entry) => {
        const url = path + (path.includes('?') ? '&' : '?') + 'expectedVersion=' + row.version,
          key = randomUUID();
        expect((await send('DELETE', url, key)).status).toBe(204);
        expect((await send('DELETE', url, key)).status).toBe(204);
      };
      const read = async (path: string, label: string) => {
        const rows = await request<Entry[]>(path, { headers: member });
        const row = rows.body.find((r) => r.name === label);
        if (!row) throw Error('Missing ' + label);
        return row;
      };
      try {
        await db
          .insert(rolePermissions)
          .values(grants.map((permission) => ({ roleId: memberRole, permission })));
        const kind = await create(t, { name: type, costUnit: 'hours' });
        const cat = await create(c, { name: category, type });
        const sub = await create(s, { type, category, name: 'Old' });
        const product = await create(p, {
          type,
          category,
          subcategory: 'Old',
          name,
          productCode: name,
          costo: 1.005,
          molPercentage: 12.345,
        });
        expect(product.costo).toBe(1.01);
        const url = p + '/' + product.id;
        const patch = url + '?expectedVersion=' + product.version;
        const boundary = {
          name: name.padEnd(255, 'N'),
          productCode: name.padEnd(50, 'C'),
          costo: 9_999_999_999_999.99,
        };
        const largest = await create(p, { type, molPercentage: 20, ...boundary });
        expect(largest).toMatchObject(boundary);
        await remove(p + '/' + largest.id, largest);
        for (const field of [
          { costo: 1e13 },
          { name: 'N'.repeat(256) },
          { productCode: 'C'.repeat(51) },
        ]) {
          const draft = {
            type,
            name: name + '-new',
            productCode: name + '-new',
            costo: 25.02,
            molPercentage: 20,
            ...field,
          };
          expect((await send('POST', p, randomUUID(), draft)).status).toBe(400);
          expect((await send('PUT', patch, randomUUID(), field)).status).toBe(400);
        }
        expect(await read(p, name)).toMatchObject(product);
        const key = randomUUID();
        expect((await send('PUT', url, key, { costo: 20 })).status).toBe(400);
        // Post-image validation fails after UPDATE. Both cost and receipt roll back.
        expect((await send('PUT', patch, key, { subcategory: 'Gone', costo: 20 })).status).toBe(
          409,
        );
        expect(await read(p, name)).toMatchObject({ version: product.version, costo: 1.01 });
        const toggle = { isDisabled: true };
        const toggled = await send('PUT', patch, key, toggle);
        expect(toggled.status).toBe(200);
        expect((await send('PUT', patch, key, { isDisabled: false })).status).toBe(409);
        const edited = await update(url, toggled.body, { costo: 22 });
        expect((await send('PUT', patch, key, toggle)).body.costo).toBe(22);
        const permission = 'catalog.internal_listing.update';
        await db
          .delete(rolePermissions)
          .where(
            and(eq(rolePermissions.roleId, memberRole), eq(rolePermissions.permission, permission)),
          );
        expect((await send('PUT', patch, key, toggle)).status).toBe(403);
        await db.insert(rolePermissions).values({ roleId: memberRole, permission });
        const next = await update(t + '/' + kind.id, kind, { costUnit: 'days' });
        expect(
          (await send('DELETE', url + '?expectedVersion=' + edited.version, randomUUID())).status,
        ).toBe(409);
        expect((await read(p, name)).costUnit).toBe('days');
        const renamed = await update(s + '/Old', sub, { type, category, newName: 'New' });
        expect((await read(p, name)).subcategory).toBe('New');
        const replacement = await create(s, { type, category, name: 'Old' });
        const suffix = '?type=' + type + '&category=' + category;
        expect(
          (
            await send(
              'DELETE',
              s + '/Old' + suffix + '&expectedVersion=' + sub.version,
              randomUUID(),
            )
          ).status,
        ).toBe(409);
        await remove(s + '/Old' + suffix, replacement);
        await remove(s + '/New' + suffix, renamed);
        const fresh = await read(c + '?type=' + type, category);
        expect(fresh.version).not.toBe(cat.version);
        // A line inserted before the gate holds KEY SHARE until commit. The
        // classification writer must see that line after waiting for the lock.
        const line = randomUUID();
        const writerClient = await pool.connect();
        const renameUrl = c + '/' + cat.id + '?expectedVersion=' + fresh.version;
        try {
          await writerClient.query('BEGIN');
          await writerClient.query(
            'INSERT INTO sale_items (id,sale_id,product_id,product_name) VALUES ($1,$2,$3,$4)',
            [line, orderIds[0], product.id, name],
          );
          const rename = send('PUT', renameUrl, randomUUID(), { name: category + 'Linked' });
          let blocked = false;
          for (let i = 0; i < 200 && !blocked; i++) {
            const probe = await writerClient.query(
              'SELECT EXISTS(SELECT FROM pg_stat_activity WHERE pg_backend_pid()=ANY(pg_blocking_pids(pid))) AS waiting',
            );
            blocked = probe.rows[0].waiting;
            if (!blocked) await Bun.sleep(20);
          }
          await writerClient.query('COMMIT');
          expect((await rename).status).toBe(409);
          expect(blocked).toBe(true);
        } finally {
          await writerClient.query('ROLLBACK');
          await writerClient.query('DELETE FROM sale_items WHERE id=$1', [line]);
          writerClient.release();
        }
        const changes = await Promise.all(
          ['A', 'B'].map((suffix) =>
            send('PUT', c + '/' + cat.id + '?expectedVersion=' + fresh.version, randomUUID(), {
              name: category + suffix,
            }),
          ),
        );
        expect(changes.map((x) => x.status).sort()).toEqual([200, 409]);
        const current = changes.find((x) => x.status === 200)?.body;
        if (!current) throw Error('Missing winning category');
        expect(await read(p, name)).toMatchObject({ category: current.name, costo: 22 });
        await remove(c + '/' + cat.id, current);
        await remove(url, await read(p, name));
        expect((await send('PUT', patch, key, toggle)).status).toBe(404);
        await remove(t + '/' + kind.id, next);
      } finally {
        await db.delete(products).where(eq(products.name, name));
        await db.delete(productCategories).where(eq(productCategories.type, type));
        await db.delete(productTypes).where(eq(productTypes.name, type));
        await db
          .delete(rolePermissions)
          .where(
            and(
              eq(rolePermissions.roleId, memberRole),
              inArray(rolePermissions.permission, grants),
            ),
          );
      }
    }, 30000);

    for (const legacy of [false, true]) {
      test(`package intents protect ordered links and audit across aliases (legacy=${legacy})`, async () => {
        const path = legacy ? '/api/product-packages' : '/api/v2/product-packages';
        const other = legacy ? '/api/v2/product-packages' : '/api/product-packages';
        const name = prefix + '-kit-' + legacy;
        const ids = Array.from({ length: 7 }, (_, i) => name + i);
        const grants = [
          'view',
          'view_packages',
          'add_package',
          'edit_package',
          'remove_package',
        ].map((x) => 'catalog.internal_listing.' + x);
        const session = secondMemberSession;
        type Entry = { id: string; name: string; version: string; items: { productId: string }[] };
        const send = (
          method: 'POST' | 'PUT' | 'DELETE',
          url: string,
          key: string,
          payload?: object,
          headers = member,
        ) =>
          request<Entry>(url, { method, headers: { ...headers, 'idempotency-key': key }, payload });
        const items = ids.map((productId) => ({ productId, ...(legacy && { quantity: 2.55 }) }));
        const payload = {
          name,
          ...(!legacy && { packageCode: name, notes: 'private' }),
          items: items.slice(0, 6),
        };
        const create = randomUUID();
        try {
          await db
            .insert(rolePermissions)
            .values(grants.map((permission) => ({ roleId: memberRole, permission })));
          await db.insert(products).values(ids.map((id) => ({ id, name: id, productCode: id })));
          const [a, b] = await Promise.all([
            send('POST', path, create, payload),
            send('POST', path, create, payload, session),
          ]);
          expect([a.status, b.status]).toEqual([201, 201]);
          expect(a.body).toEqual(b.body);
          const { id, version } = a.body;
          expect(version).toMatch(/^[a-f0-9]{64}$/);
          const list = async () =>
            (await request<Entry[]>(other + '?withVersion=true', { headers: member })).body.find(
              (x) => x.id === id,
            );
          expect((await list())?.version).toBe(version);
          const url = path + '/' + id;
          const stale = url + '?expectedVersion=' + version;
          const independent = await send('POST', path, randomUUID(), {
            ...payload,
            name: name + '-other',
            ...(!legacy && { packageCode: name + '-other' }),
          });
          expect(independent.status).toBe(201);
          expect(independent.body.id).not.toBe(id);
          expect((await send('PUT', url, randomUUID(), payload)).status).toBe(400);
          const update = randomUUID();
          const links = { ...payload, items };
          await db.update(products).set({ isDisabled: true }).where(eq(products.id, ids[6]));
          expect((await send('PUT', stale, update, links)).status).toBe(400);
          expect((await list())?.version).toBe(version);
          await db.update(products).set({ isDisabled: false }).where(eq(products.id, ids[6]));
          const changed = await send('PUT', stale, update, links);
          expect(changed.status).toBe(200);
          expect(
            (await send('PUT', stale, randomUUID(), { ...payload, name: name + 'x' })).status,
          ).toBe(409);
          expect((await send('DELETE', stale, randomUUID())).status).toBe(409);
          expect((await list())?.items).toHaveLength(7);
          const remote = await callTool(writer, 'praetor_mutate', {
            method: 'PUT',
            path: url,
            query: { expectedVersion: version },
            body: links,
            idempotencyKey: update,
          });
          expect(remote.body.result.structuredContent).toMatchObject({
            status: 200,
            body: changed.body,
          });
          expect((await send('PUT', stale, update, payload)).status).toBe(409);
          const current = url + '?expectedVersion=' + changed.body.version;
          const edits = await Promise.all(
            ['a', 'b'].map((s) => send('PUT', current, randomUUID(), { ...links, name: name + s })),
          );
          expect(edits.map((x) => x.status).sort()).toEqual([200, 409]);
          const latest = await list();
          if (!latest) throw new Error('Missing package after simultaneous changes');
          expect((await send('PUT', stale, update, links)).body.version).toBe(latest.version);
          // A change visible only through the other projection also invalidates this draft.
          const otherPayload = {
            name,
            ...(legacy && { notes: 'new' }),
            items: ids.map((productId) => ({ productId, ...(!legacy && { quantity: 4.25 }) })),
          };
          const cross = await send(
            'PUT',
            other + '/' + id + '?expectedVersion=' + latest.version,
            randomUUID(),
            { ...otherPayload, name: edits.find((x) => x.status === 200)?.body.name },
          );
          expect(cross.status).toBe(200);
          expect(cross.body.version).not.toBe(latest.version);
          expect(
            (await send('DELETE', url + '?expectedVersion=' + latest.version, randomUUID())).status,
          ).toBe(409);
          const del = randomUUID();
          const target = url + '?expectedVersion=' + cross.body.version;
          expect((await send('DELETE', target, del)).status).toBe(204);
          expect((await send('DELETE', target, del)).status).toBe(204);
          expect((await send('POST', path, create, payload)).status).toBe(404);
          expect(await list()).toBeUndefined();
          expect(await db.select().from(auditLogs).where(eq(auditLogs.entityId, id))).toHaveLength(
            5,
          );
          await db
            .delete(rolePermissions)
            .where(
              and(
                eq(rolePermissions.roleId, memberRole),
                eq(rolePermissions.permission, grants[4]),
              ),
            );
          expect((await send('DELETE', target, del)).status).toBe(403);
        } finally {
          await db
            .delete(productPackages)
            .where(
              inArray(productPackages.name, [
                name,
                name + 'a',
                name + 'b',
                name + 'x',
                name + '-other',
              ]),
            );
          await db.delete(products).where(inArray(products.id, ids));
          await db
            .delete(rolePermissions)
            .where(
              and(
                eq(rolePermissions.roleId, memberRole),
                inArray(rolePermissions.permission, grants),
              ),
            );
        }
      }, 30000);
    }

    test('package grants apply to MCP and HTTP, with document-owned snapshots across the pipeline', async () => {
      const legacyRoute = '/api/product-packages';
      const route = '/api/v2/product-packages';
      const ids = [prefix + '-prod1', prefix + '-prod2'];
      const grants = [
        'catalog.internal_listing.view',
        'catalog.internal_listing.view_packages',
        'catalog.internal_listing.add_package',
        'catalog.internal_listing.edit_package',
        'catalog.internal_listing.remove_package',
        'sales.client_quotes.create',
        'sales.client_quotes.update',
        'sales.client_quotes.view',
        'sales.client_quotes.transition',
        'sales.client_quotes.promote',
        'sales.client_quotes.rollback',
        'sales.client_offers.delete',
        'sales.client_quotes.history',
        'sales.client_quotes.restore',
        'sales.client_offers.create',
        'sales.client_offers.view',
        'sales.client_offers.transition',
        'sales.client_offers.update',
        'sales.client_offers.accept',
        'sales.client_offers.history',
        'sales.client_offers.restore',
        'accounting.clients_orders.create',
        'accounting.clients_orders.update',
        'accounting.clients_orders.accept',
        'accounting.clients_orders.history',
        'accounting.clients_invoices.create',
        'accounting.clients_invoices.update',
      ];
      const grant = async (...permissions: string[]) =>
        db
          .insert(rolePermissions)
          .values(permissions.map((permission) => ({ roleId: memberRole, permission })));
      const quotePath = '/api/sales/client-quotes';
      const offerPath = '/api/sales/client-offers';
      const name = prefix + ' Package';
      const notes = 'Nota interna 🧰\nVerificare disponibilità';
      const packageCode = prefix + '_PKG';
      const data = {
        name,
        packageCode,
        items: ids.map((productId) => ({ productId })),
      };
      const read = async (token: string, path = route) =>
        (await callTool(token, 'praetor_retrieve', { path })).body.result.structuredContent;
      const write = async (token: string) =>
        (
          await callTool<{ status: number; body: { id: string } }>(token, 'praetor_mutate', {
            method: 'POST',
            path: route,
            body: { ...data, notes },
          })
        ).body.result;
      const send = async (path: string, payload: object, method: 'POST' | 'PUT' = 'POST') =>
        request(path, { headers: member, method, payload });
      const client = prefix + '-client-pkg';
      const items = data.items.map((row, i) => ({
        ...row,
        quantity: i + 1.5,
        productName: ids[i],
        unitType: i ? 'hours' : 'days',
        // Back-solve the two net revenues through fractional quantities, two years and 10% off.
        unitPrice: (i ? 7100 : 7000) / ((i + 1.5) * 2 * 0.9),
        discount: 10,
        durationMonths: 24,
        durationUnit: 'years',
        packageGroup: { instanceId: 'a794cd08-b5c0-4c8f-a352-263251740709', name, collapsed: true },
      }));
      const candidate = {
        name: 'Base',
        discount: 5,
        expirationDate: '2099-12-31',
        communicationChannelId: 'qcc_email',
        items,
      };
      const createQuote = (lines: typeof items) =>
        send(quotePath, {
          clientId: client,
          clientName: client,
          candidates: [{ ...candidate, items: lines }],
        });
      type Lines = {
        id: string;
        items: ((typeof items)[number] & { id: string })[];
        discount: number;
      };
      const withoutGroups = (doc: Lines) =>
        doc.items.map(({ packageGroup: _group, ...line }) => line);
      const rejectLostGroups = async (url: string, payload: object) => {
        const res = await send(url, payload, 'PUT');
        expect(res.status, JSON.stringify(res.body)).toBe(409);
        expect(res.body).toMatchObject({ error: expect.stringContaining('Reload') });
      };
      const assertUnitPrices = (document: Lines) => {
        for (const { productId, unitPrice } of items) {
          expect(document.items).toContainEqual(expect.objectContaining({ productId, unitPrice }));
        }
      };
      const assertLines = (document: Lines, collapsed: boolean) => {
        expect(document.discount).toBe(5);
        expect(document.items).toHaveLength(2);
        for (const item of items)
          expect(document.items.find((line) => line.productId === item.productId)).toMatchObject({
            ...item,
            // 99.08 / 8 = 12.385. Charging 12.39 gives 99.21% MOL, keeping 12.385 would give 99.22%.
            productCost: item.productId === ids[0] ? 99.97 : 99.08,
            saleBasis: {
              kind: 'price',
              value: item.productId === ids[0] ? item.unitPrice / 8 : item.unitPrice * 8,
            },
            productCostUnit: item.productId === ids[0] ? 'hours' : 'days',
            productMolPercentage: item.productId === ids[0] ? 69.15 : 99.21,
            packageGroup: { ...item.packageGroup, collapsed },
          });
      };
      try {
        await db.insert(clients).values({ id: client, name: client });
        await db.insert(products).values(
          ids.map((id, i) => ({
            id,
            name: id,
            costUnit: i ? ('days' as const) : ('hours' as const),
            productCode: id,
            costo: i ? '99.08' : '99.97',
            molPercentage: '5.00',
          })),
        );
        const legacy = { name: name + ' Legacy', items: [{ productId: ids[0], quantity: 2.5 }] };
        expect((await read(denied, legacyRoute)).status).toBe(403);
        expect((await read(denied)).status).toBe(403);
        await grant(grants[0]);
        expect((await read(reader)).status).toBe(403);
        await grant(grants[1]);
        expect((await send(legacyRoute, legacy)).status).toBe(403);
        expect((await send(route, data)).status).toBe(403);
        await grant(grants[2]);
        // Existing tabs and MCP consumers keep the original contract during migration.
        const oldCreate = await send(legacyRoute, legacy);
        expect(oldCreate.status).toBe(201);
        const legacyId = (oldCreate.body as { id: string }).id;
        const legacyUrl = legacyRoute + '/' + legacyId;
        expect(oldCreate.body).toEqual({ id: legacyId, ...legacy });
        expect((await read(reader, legacyRoute)).body).toContainEqual(oldCreate.body);
        expect((await send(legacyUrl, legacy, 'PUT')).status).toBe(403);
        expect((await write(reader)).isError).toBe(true);
        expect((await send(route, { ...data, items: [data.items[0], data.items[0]] })).status).toBe(
          400,
        );
        for (const invalid of [
          [{ productId: ids[1], quantity: 2 }],
          [{ productId: ids[1], quantity: 1 }],
          [{ productId: [ids[1]] }],
          [{ productId: ids[0] }, { productId: ' ' + ids[0] }],
          [],
          Array.from({ length: 501 }, () => ({ productId: ids[1] })),
        ])
          expect((await send(route, { ...data, items: invalid })).status).toBe(400);
        expect((await send(route, { ...data, name: 'invalid\u0000' })).status).toBe(400);
        for (const invalid of [42, ['note'], 'bad\u0000note', '\ud800', 'x'.repeat(2001)]) {
          expect((await send(route, { ...data, notes: invalid })).status).toBe(400);
        }
        for (const invalid of [
          undefined,
          null,
          42,
          ['code'],
          '',
          '  ',
          'A B',
          'X/Y',
          'à',
          'a'.repeat(51),
        ]) {
          expect((await send(route, { ...data, packageCode: invalid })).status).toBe(400);
        }
        const created = await write(writer);
        expect(created.structuredContent).toMatchObject({ status: 201, body: { ...data, notes } });
        const id = created.structuredContent.body.id;
        const url = route + '/' + id;
        expect((await read(reader)).body).toContainEqual({ id, ...data, notes });
        const duplicateCode = await send(route, {
          ...data,
          name: name + ' Copy',
          packageCode: ' ' + packageCode + ' ',
        });
        expect(duplicateCode).toMatchObject({
          status: 409,
          body: { error: 'Package code already in use' },
        });
        expect(await send(route, { ...data, packageCode: packageCode + '-ALT' })).toMatchObject({
          status: 409,
          body: { error: 'Package name already in use' },
        });
        expect((await send(url, { ...data, notes: 'Denied' }, 'PUT')).status).toBe(403);
        expect((await request(url, { headers: member, method: 'DELETE' })).status).toBe(403);
        await grant(...grants.slice(3));
        const linkOnly = { name: legacy.name, items: [{ productId: ids[0] }] };
        const linkedUrl = route + '/' + legacyId;
        expect((await read(reader)).body).toContainEqual({
          id: legacyId,
          ...linkOnly,
          packageCode: null,
          notes: null,
        });
        const withMetadata = { ...linkOnly, packageCode: packageCode + '-OLD', notes };
        expect((await send(linkedUrl, withMetadata, 'PUT')).status).toBe(200);
        expect((await read(reader, legacyRoute)).body).toContainEqual(oldCreate.body);
        const legacyUpdate = { ...legacy, items: [{ productId: ids[0], quantity: 3.75 }] };
        const oldWrite = await callTool(writer, 'praetor_mutate', {
          method: 'PUT',
          path: legacyUrl,
          body: legacyUpdate,
        });
        expect(oldWrite.body.result.structuredContent).toMatchObject({
          status: 200,
          body: { ...legacyUpdate, id: legacyId },
        });
        expect(
          (
            await send(
              legacyUrl,
              { ...legacy, items: [{ productId: ids[0], quantity: 2.555 }] },
              'PUT',
            )
          ).status,
        ).toBe(400);
        expect((await read(reader)).body).toContainEqual({ ...withMetadata, id: legacyId });
        expect((await read(reader, legacyRoute)).body).toContainEqual({
          ...legacyUpdate,
          id: legacyId,
        });
        expect((await request(legacyUrl, { headers: member, method: 'DELETE' })).status).toBe(204);
        await db.update(products).set({ isDisabled: true }).where(eq(products.id, ids[0]));
        expect(
          (await send(url, { ...data, name: 'changed', notes: 'Unavailable' }, 'PUT')).status,
        ).toBe(400);
        expect((await read(reader)).body).toContainEqual({ id, ...data, notes });
        await db.update(products).set({ isDisabled: false }).where(eq(products.id, ids[0]));
        expect(
          (
            await createQuote([
              items[0],
              { ...items[1], packageGroup: { ...items[1].packageGroup, collapsed: false } },
            ])
          ).status,
        ).toBe(400);
        // Shared products are distinct links. Keep legacy data on retained links, even on reorder.
        const second = {
          name: name + ' Copy',
          packageCode: packageCode.toLowerCase(),
          items: [data.items[0]],
        };
        const copy = await send(route, second);
        expect(copy.status).toBe(201);
        expect((await read(reader)).body).toContainEqual({
          ...second,
          id: (copy.body as { id: string }).id,
          notes: null,
        });
        expect(
          (await send(url, { ...data, packageCode: second.packageCode, notes: 'Conflict' }, 'PUT'))
            .status,
        ).toBe(409);
        expect((await send(url, { ...data, packageCode: null }, 'PUT')).status).toBe(400);
        expect((await read(reader)).body).toContainEqual({ id, ...data, notes });
        const links = () =>
          db.select().from(productPackageItems).where(eq(productPackageItems.productId, ids[0]));
        expect((await links()).map((link) => Number(link.quantity))).toEqual([1, 1]);
        await db
          .update(productPackageItems)
          .set({ quantity: '2.50' })
          .where(
            and(eq(productPackageItems.packageId, id), eq(productPackageItems.productId, ids[0])),
          );
        const withQuantity = { name, items: [{ productId: ids[0], quantity: 3 }] };
        expect((await send(url, withQuantity, 'PUT')).status).toBe(400);
        expect(
          (
            await callTool(writer, 'praetor_mutate', {
              method: 'PUT',
              path: url,
              body: withQuantity,
            })
          ).body.result.structuredContent.status,
        ).toBe(400);
        const reordered = { name, items: [...data.items].reverse() };
        expect((await send(url, reordered, 'PUT')).body).toEqual({
          id,
          ...reordered,
          packageCode,
          notes,
        });
        expect(await links()).toContainEqual({
          packageId: id,
          productId: ids[0],
          quantity: '2.50',
          position: 1,
        });
        // Omitting notes must preserve the catalog value.
        expect((await send(url, data, 'PUT')).body).toEqual({ id, ...data, notes });
        for (const value of ['   ', '  Edited  ', null, 'à'.repeat(2000)]) {
          const result = await send(url, { ...data, notes: value }, 'PUT');
          const expected = { id, ...data, notes: value?.trim() || null };
          expect(result.body).toEqual(expected);
          expect((await read(reader)).body).toContainEqual(expected);
        }
        const boundary = { ...data, name: 'è'.repeat(149) + '🧰', notes: 'x'.repeat(1999) + '🧰' };
        expect((await send(url, boundary, 'PUT')).body).toEqual({ id, ...boundary });
        for (const field of ['name', 'notes'] as const) {
          const overflow = { ...boundary, [field]: boundary[field] + 'x' };
          expect((await send(url, overflow, 'PUT')).status).toBe(400);
        }
        expect((await request(route, { headers: member })).body).toContainEqual({
          id,
          ...boundary,
        });
        const newCode = packageCode.padEnd(50, 'X');
        const update = await callTool(writer, 'praetor_mutate', {
          method: 'PUT',
          path: url,
          body: { ...data, packageCode: ' ' + newCode + ' ', notes },
        });
        expect(update.body.result.structuredContent).toMatchObject({
          status: 200,
          body: { packageCode: newCode, notes },
        });
        expect((await read(reader)).body).toContainEqual({
          ...data,
          id,
          packageCode: newCode,
          notes,
        });
        const events = await db.select().from(auditLogs).where(eq(auditLogs.entityId, id));
        expect(events.map((event) => event.action)).toEqual(
          expect.arrayContaining(['product_package.created', 'product_package.updated']),
        );
        expect(
          events.find((e) => e.action === 'product_package.created')?.details?.secondaryLabel,
        ).toBe(packageCode);
        expect(
          events.some(
            (e) => e.action === 'product_package.updated' && e.details?.secondaryLabel === newCode,
          ),
        ).toBe(true);
        expect(JSON.stringify(events)).not.toContain('Nota interna');
        // Exercise the same package in its original units. Older MCP callers
        // change only unitType and send the previous price back unchanged.
        const target = { kind: 'mol', value: 99 };
        const original = items.map((item, i) => ({
          ...item,
          unitType: i ? 'days' : 'hours',
          unitPrice: i ? 9908 : 9997,
          saleBasis: target,
        }));
        const priced = await createQuote(original);
        expect(priced.status, JSON.stringify(priced.body)).toBe(201);
        const draft = priced.body as Lines & { candidates: { id: string }[] };
        const updateUnits = (rows: Lines['items']) => ({
          clientId: client,
          clientName: client,
          candidates: [
            {
              ...candidate,
              id: draft.candidates[0].id,
              items: rows.map((row) => ({
                ...row,
                unitType: row.unitType === 'days' ? 'hours' : 'days',
              })),
            },
          ],
        });
        const draftPath = quotePath + '/' + draft.id;
        const switched = (
          await callTool<{ status: number; body: Lines }>(writer, 'praetor_mutate', {
            method: 'PUT',
            path: draftPath,
            body: updateUnits(draft.items),
          })
        ).body.result.structuredContent;
        expect(switched.status, JSON.stringify(switched.body)).toBe(200);
        expect(switched.body.items).toMatchObject([
          { unitType: 'days', unitPrice: 79976, productMolPercentage: 99, saleBasis: target },
          { unitType: 'hours', unitPrice: 1239, productMolPercentage: 99, saleBasis: target },
        ]);
        const restored = await send(draftPath, updateUnits(switched.body.items), 'PUT');
        expect(restored.status, JSON.stringify(restored.body)).toBe(200);
        expect((restored.body as Lines).items).toMatchObject(original);
        const createKey = randomUUID();
        const createOnce = () =>
          request(quotePath, {
            method: 'POST',
            headers: { ...member, 'Idempotency-Key': createKey },
            payload: { clientId: client, clientName: client, candidates: [candidate] },
          });
        const [createdQuote, duplicateResponse] = await Promise.all([createOnce(), createOnce()]);
        expect(duplicateResponse.body).toEqual(createdQuote.body);
        expect(createdQuote.status, JSON.stringify(createdQuote.body)).toBe(201);
        const quote = createdQuote.body as Lines & { candidates: { id: string }[] };
        assertLines(quote, true);
        // No subsequent save, conversion or revision may consult the live rate again.
        await db
          .update(products)
          .set({ costUnit: 'unit', costo: '1.00' })
          .where(inArray(products.id, ids));
        // Duplicating a quote or a variant assigns new row IDs without repricing the copy.
        const copiedItems = quote.items.map(({ id, ...line }) => ({
          ...line,
          copiedFromItemId: id,
        }));
        const readQuote = 'sales.client_quotes.view';
        await db
          .delete(rolePermissions)
          .where(
            and(eq(rolePermissions.roleId, memberRole), eq(rolePermissions.permission, readQuote)),
          );
        expect((await createQuote(copiedItems)).status).toBe(400);
        await grant(readQuote);
        const duplicate = await createQuote(copiedItems);
        expect(duplicate.status, JSON.stringify(duplicate.body)).toBe(201);
        assertLines(duplicate.body as Lines, true);
        const mismatched = copiedItems.map((item, i) => ({
          ...item,
          copiedFromItemId: copiedItems[1 - i].copiedFromItemId,
        }));
        expect((await createQuote(mismatched)).status).toBe(400);
        expect(
          (await send(url, { name: 'Renamed ' + prefix, items: [data.items[1]] }, 'PUT')).status,
        ).toBe(200);
        expect(await links()).toHaveLength(1);
        expect((await request(url, { headers: member, method: 'DELETE' })).status).toBe(204);
        const [deletion] = await db
          .select()
          .from(auditLogs)
          .where(and(eq(auditLogs.entityId, id), eq(auditLogs.action, 'product_package.deleted')));
        expect(deletion?.details?.secondaryLabel).toBe(newCode);
        expect((await read(reader)).body).toContainEqual({
          ...second,
          id: (copy.body as { id: string }).id,
          notes: null,
        });
        const path = quotePath + '/' + quote.id;
        await rejectLostGroups(path, {
          clientId: client,
          clientName: client,
          candidates: [{ ...candidate, id: quote.candidates[0].id, items: withoutGroups(quote) }],
        });
        const restoreSent = async (url: string, description: string) => {
          const draft = await send(url, { status: 'draft' }, 'PUT');
          const versions = async () =>
            (await request<{ id: string }[]>(url + '/versions', { headers: member })).body;
          const target = (await versions())[0].id;
          await send(url, { description }, 'PUT');
          const changed = await send(url, { status: 'sent' }, 'PUT');
          const before = await send(url, { status: 'draft' }, 'PUT');
          const count = (await versions()).length;
          const key = randomUUID();
          const restore = (version: unknown, intent: string) =>
            request(
              url +
                '/versions/' +
                target +
                '/restore?expectedVersion=' +
                (version as { updatedAt: number }).updatedAt,
              {
                method: 'POST',
                headers: { ...member, 'Idempotency-Key': intent },
              },
            );
          expect((await restore(draft.body, key)).status).toBe(409);
          const [first, second] = await Promise.all([
            restore(before.body, key),
            restore(before.body, key),
          ]);
          expect(first.status, JSON.stringify(first.body)).toBe(200);
          expect(second.body).toEqual(first.body);
          expect((await restore(before.body, key)).body).toEqual(first.body);
          expect((await restore(before.body, randomUUID())).status).toBe(409);
          expect(await versions()).toHaveLength(count + 1);
          expect(first.body).toMatchObject({
            status: 'sent',
            revisionNumber: (changed.body as { revisionNumber: number }).revisionNumber + 1,
          });
          return first.body;
        };
        expect((await send(path, { status: 'sent' }, 'PUT')).status).toBe(200);
        const firstRevision = await request<{ id: string }[]>(path + '/revisions', {
          headers: member,
        });
        await send(path, { status: 'draft' }, 'PUT');
        const editedQuote = await send(path, { description: 'Later description' }, 'PUT');
        expect(editedQuote.body).toMatchObject({ description: 'Later description' });
        const restoredQuote = await request(
          path +
            '/revisions/' +
            firstRevision.body[0].id +
            '/restore?expectedUpdatedAt=' +
            (editedQuote.body as { updatedAt: number }).updatedAt,
          { method: 'POST', headers: { ...member, 'Idempotency-Key': randomUUID() } },
        );
        expect(restoredQuote.status, JSON.stringify(restoredQuote.body)).toBe(200);
        expect(restoredQuote.body).toMatchObject({ status: 'draft', description: null });
        expect((await send(path, { status: 'sent' }, 'PUT')).status).toBe(200);
        const sentQuote = (await restoreSent(path, 'Changed quote')) as typeof quote;
        assertLines(sentQuote, true);
        const candidateId = sentQuote.candidates[0].id;
        const promoteKey = randomUUID();
        const promote = (version: number, key = promoteKey) =>
          request<{
            quote: { updatedAt: number; linkedOfferUpdatedAt: number };
            offer: Lines & { updatedAt: number };
          }>(path + '/promote?expectedVersion=' + version, {
            method: 'POST',
            headers: { ...member, 'Idempotency-Key': key },
            payload: { candidateId },
          });
        const stamp = (sentQuote as typeof sentQuote & { updatedAt: number }).updatedAt;
        expect((await promote(stamp - 1)).status).toBe(409);
        const [a, b] = await Promise.all([promote(stamp), promote(stamp)]);
        expect(a.status, JSON.stringify(a.body)).toBe(200);
        expect(b.body).toEqual(a.body);
        expect(a.body.quote.linkedOfferUpdatedAt).toBe(a.body.offer.updatedAt);
        expect((await promote(stamp, randomUUID())).status).toBe(409);
        const rollbackKey = randomUUID();
        const undo = (key = rollbackKey, offerVersion = a.body.offer.updatedAt) =>
          request(
            path +
              '/promotion/rollback?' +
              new URLSearchParams({
                candidateId,
                offerId: a.body.offer.id,
                expectedVersion: String(a.body.quote.updatedAt),
                offerVersion: String(offerVersion),
              }),
            { method: 'POST', headers: { ...member, 'Idempotency-Key': key } },
          );
        expect((await undo(rollbackKey, a.body.offer.updatedAt - 1)).status).toBe(409);
        const [firstUndo, secondUndo] = await Promise.all([undo(), undo()]);
        expect(firstUndo.status, JSON.stringify(firstUndo.body)).toBe(200);
        expect(secondUndo.body).toEqual(firstUndo.body);
        const next = await send(path, { status: 'sent' }, 'PUT');
        const promoted = await promote(
          (next.body as { updatedAt: number }).updatedAt,
          randomUUID(),
        );
        expect((await undo()).status).toBe(409);
        expect((await undo(randomUUID())).status).toBe(409);
        expect((await promote(stamp)).status).toBe(409);

        expect(promoted.status, JSON.stringify(promoted.body)).toBe(200);
        const offer = promoted.body.offer;
        assertLines(offer, true);
        const offerUrl = offerPath + '/' + offer.id;
        await rejectLostGroups(offerUrl, { items: withoutGroups(offer) });
        await rejectLostGroups(offerUrl, { items: [offer.items[0], withoutGroups(offer)[1]] });
        const detailed = offer.items.map((line) => ({
          ...line,
          packageGroup: { ...line.packageGroup, collapsed: false },
        }));
        const edited = await send(
          offerUrl,
          { updatedAt: offer.updatedAt, items: detailed.toReversed() },
          'PUT',
        );
        expect(edited.status, JSON.stringify(edited.body)).toBe(200);
        assertLines(edited.body as Lines, false);
        const stale = await send(
          offerUrl,
          { updatedAt: offer.updatedAt, notes: 'stale', items: offer.items },
          'PUT',
        );
        expect(stale.status).toBe(409);
        expect(stale.body).toMatchObject({ errorCode: 'stale_offer' });
        const offered = await callTool<{ offers: Lines[] }>(reader, 'praetor_list_offers');
        const expectedOrder = detailed.map((item) => item.productId).reverse();
        expect(
          offered.body.result.structuredContent.offers
            .find((item) => item.id === offer.id)
            ?.items.map((item) => item.productId),
        ).toEqual(expectedOrder);
        const updateOffer = async (patch: object) => {
          const response = await send(offerUrl, patch, 'PUT');
          expect(response.status, JSON.stringify(response.body)).toBe(200);
          return response.body as { revisionNumber: number; updatedAt: number };
        };
        await updateOffer({ description: 'Original' });
        expect((await updateOffer({ status: 'sent' })).revisionNumber).toBe(1);
        const historyUrl = offerUrl + '/revisions';
        const revisions = await request<{ id: string }[]>(historyUrl, { headers: member });
        const firstUrl = historyUrl + '/' + revisions.body[0].id;
        const first = await request(firstUrl, { headers: member });
        await updateOffer({ status: 'draft' });
        expect((await updateOffer({ status: 'sent' })).revisionNumber).toBe(1);
        await updateOffer({ status: 'draft' });
        await updateOffer({ description: 'Updated' });
        const resent = await updateOffer({ status: 'sent' });
        await updateOffer({ status: 'draft' });
        const beforeRestore = await updateOffer({ discount: 15 });
        const restoreRevision = (key: string) =>
          request(firstUrl + '/restore?expectedUpdatedAt=' + beforeRestore.updatedAt, {
            method: 'POST',
            headers: { ...member, 'Idempotency-Key': key },
          });
        const restoreKey = crypto.randomUUID();
        const [restoredOffer, replayedOffer] = await Promise.all([
          restoreRevision(restoreKey),
          restoreRevision(restoreKey),
        ]);
        expect(replayedOffer.body).toEqual(restoredOffer.body);
        expect((await restoreRevision(crypto.randomUUID())).status).toBe(409);
        expect(restoredOffer.status, JSON.stringify(restoredOffer.body)).toBe(200);
        expect(restoredOffer.body).toMatchObject({
          description: 'Original',
          discount: 5,
          status: 'draft',
        });
        expect(resent.revisionNumber).toBe(2);
        expect((await request(firstUrl, { headers: member })).body).toEqual(first.body);
        expect((await updateOffer({ status: 'sent' })).revisionNumber).toBe(3);
        const sentOffer = await restoreSent(offerUrl, 'Changed offer');
        expect(sentOffer).toMatchObject({ description: 'Original', discount: 5 });
        const acceptKey = randomUUID();
        const accept = (key: string) =>
          request(offerUrl, {
            method: 'PUT',
            headers: { ...member, 'Idempotency-Key': key },
            payload: {
              status: 'accepted',
              updatedAt: (sentOffer as { updatedAt: number }).updatedAt,
            },
          });
        const [accepted, acceptedAgain] = await Promise.all([accept(acceptKey), accept(acceptKey)]);
        expect(acceptedAgain.status, JSON.stringify(acceptedAgain.body)).toBe(200);
        expect(acceptedAgain.body).toMatchObject({ id: offer.id, status: 'accepted' });
        expect((await accept(randomUUID())).status).toBe(409);
        expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
        const orders = await request<(Lines & { linkedOfferId: string })[]>('/api/clients-orders', {
          headers: member,
        });
        expect(orders.body.filter((o) => o.linkedOfferId === offer.id)).toHaveLength(1);
        const order = orders.body.find((o) => o.linkedOfferId === offer.id);
        if (!order) throw new Error('No generated order');
        const listedOffer = async () =>
          (await request<Lines[]>(offerPath, { headers: member })).body.find(
            (row) => row.id === offer.id,
          );
        expect(await listedOffer()).toMatchObject({
          hasLinkedOrder: true,
          linkedOrderId: order.id,
        });
        const orderView = 'accounting.clients_orders.view';
        await db
          .delete(rolePermissions)
          .where(
            and(eq(rolePermissions.roleId, memberRole), eq(rolePermissions.permission, orderView)),
          );
        try {
          const restricted = await listedOffer();
          expect(restricted).toMatchObject({ hasLinkedOrder: true });
          expect(restricted).not.toHaveProperty('linkedOrderId');
          const result = await callTool<{ offers: Lines[] }>(reader, 'praetor_list_offers');
          expect(
            result.body.result.structuredContent.offers.find((row) => row.id === offer.id),
          ).toEqual(restricted);
        } finally {
          await grant(orderView);
        }
        assertLines(order, false);
        const mcpOrders = await callTool<{ clientOrders: Lines[] }>(reader, 'praetor_list_orders');
        expect(
          mcpOrders.body.result.structuredContent.clientOrders.find((item) => item.id === order.id),
        ).toEqual(order);
        expect(order.items.map((item) => item.productId)).toEqual(expectedOrder);
        const orderPath = '/api/clients-orders/' + order.id;
        await rejectLostGroups(orderPath, { items: withoutGroups(order) });
        const updated = await send(
          orderPath,
          {
            items: order.items.map((line) => ({
              ...line,
              packageGroup: { ...line.packageGroup, collapsed: true },
            })),
          },
          'PUT',
        );
        expect(updated.status, JSON.stringify(updated.body)).toBe(200);
        assertLines(updated.body as Lines, true);
        const versions = await request<{ id: string }[]>(orderPath + '/versions', {
          headers: member,
        });
        expect(versions.body).toHaveLength(1);
        const history = await request<{ snapshot: Lines }>(
          orderPath + '/versions/' + versions.body[0].id,
          { headers: member },
        );
        assertUnitPrices(history.body.snapshot);
        expect(history.body.snapshot.items.find((line) => line.productId === ids[0])).toMatchObject(
          {
            productCostUnit: 'hours',
            productCost: 99.97,
          },
        );
        expect(history.body.snapshot.items[0].packageGroup).toEqual({
          ...items[0].packageGroup,
          collapsed: false,
        });
        const revision = await request<{ id: string }[]>(path + '/revisions', { headers: member });
        const snapshot = await request<{ snapshot: Lines }>(
          path + '/revisions/' + revision.body[0].id,
          { headers: member },
        );
        assertUnitPrices(snapshot.body.snapshot);
        expect(
          snapshot.body.snapshot.items.find((line) => line.productId === ids[1]),
        ).toMatchObject({
          productCostUnit: 'days',
          productCost: 99.08,
        });
        expect(snapshot.body.snapshot.items[0].packageGroup).toEqual(items[0].packageGroup);
        const invoice = await send('/api/invoices', {
          clientId: client,
          clientName: client,
          linkedSaleId: order.id,
          issueDate: '2026-01-02',
          dueDate: '2026-02-02',
          items: (updated.body as Lines).items.map((item) => ({
            ...item,
            description: item.productName,
            unitOfMeasure: 'unit',
            taxRate: item.productId === ids[0] ? 10 : 22,
            packageGroup: undefined,
          })),
        });
        expect(invoice.status, JSON.stringify(invoice.body)).toBe(201);
        // Two years, 10% line discount, VAT 10% and 22% on the individual taxable lines.
        const invoiceTotals = { subtotal: 14100, taxTotal: 2262, total: 16362 };
        expect(invoice.body).toMatchObject(invoiceTotals);
        assertUnitPrices(invoice.body as Lines);
        expect((invoice.body as Lines).items.every((line) => line.packageGroup.collapsed)).toBe(
          true,
        );
        const invoicePath = '/api/invoices/' + (invoice.body as Lines).id;
        const legacyItems = withoutGroups(invoice.body as Lines);
        await rejectLostGroups(invoicePath, { items: legacyItems });
        await rejectLostGroups(invoicePath, {
          items: legacyItems,
          removedPackageGroupIds: [randomUUID()],
        });
        const ungrouped = await send(
          invoicePath,
          { items: legacyItems, removedPackageGroupIds: [items[0].packageGroup.instanceId] },
          'PUT',
        );
        expect(ungrouped.status, JSON.stringify(ungrouped.body)).toBe(200);
        expect((ungrouped.body as Lines).items.every((line) => !line.packageGroup)).toBe(true);
        expect(ungrouped.body).toMatchObject(invoiceTotals);
        assertUnitPrices(ungrouped.body as Lines);

        // Two open editors each add a different package to the same confirmed order.
        // Saving second must not silently drop the first addition.
        expect((await send(orderPath, { status: 'confirmed' }, 'PUT')).status).toBe(200);
        const addGroup = () =>
          send(
            orderPath,
            {
              items: [
                ...(updated.body as Lines).items,
                {
                  ...items[0],
                  packageGroup: { ...items[0].packageGroup, instanceId: randomUUID() },
                },
              ],
            },
            'PUT',
          );
        const saves = await Promise.all([addGroup(), addGroup()]);
        expect(saves.map((save) => save.status).sort()).toEqual([200, 409]);
        expect(saves.find((save) => save.status === 409)?.body).toMatchObject({
          error: expect.stringContaining('Reload'),
        });
      } finally {
        await db.delete(invoices).where(eq(invoices.clientId, client));
        await db.delete(sales).where(eq(sales.clientId, client));
        await db.delete(customerOffers).where(eq(customerOffers.clientId, client));
        await db.delete(quotes).where(eq(quotes.clientId, client));
        await db.delete(clients).where(eq(clients.id, client));
        await db
          .delete(productPackages)
          .where(
            inArray(productPackages.name, [
              name,
              name + ' Copy',
              name + ' Legacy',
              'Renamed ' + prefix,
            ]),
          );
        await db.delete(products).where(inArray(products.id, ids));
        await db
          .delete(rolePermissions)
          .where(
            and(
              eq(rolePermissions.roleId, memberRole),
              inArray(rolePermissions.permission, grants),
            ),
          );
      }
    }, 30000);

    test('inventory retries preserve one intent across sessions, MCP and intervening changes', async () => {
      const grants = [
        'inventory.assets.view',
        'inventory.assets.create',
        'inventory.assets.update',
        'inventory.catalog.update',
        'inventory.subscriptions.view',
        'inventory.subscriptions.create',
        'inventory.subscriptions.update',
        'inventory.assets.add_type',
        'inventory.assets.edit_type',
        'inventory.assets.remove_type',
        'hr.work_units_all.view',
      ];
      const code = prefix + '-intent';
      const second = await signIn(ownerId);
      const other = await signIn(reviewerId);
      const api = async (
        method: 'POST' | 'PUT' | 'DELETE',
        path: string,
        payload: object,
        key: string,
        session = member,
      ) => {
        const { status, body } = await request<{
          id: string;
          inserted?: number;
          duplicates?: number;
        }>('/api/inventory/' + path, {
          method,
          headers: { ...session, 'Idempotency-Key': key },
          payload,
        });
        return { status, body };
      };
      const same = async (
        method: 'POST' | 'PUT' | 'DELETE',
        path: string,
        payload: object,
        key = randomUUID(),
      ) => {
        const [a, b] = await Promise.all([
          api(method, path, payload, key),
          api(method, path, payload, key, second),
        ]);
        expect(a.status).toBe(method === 'POST' ? 201 : 200);
        expect(b).toEqual(a);
        return a.body.id;
      };
      const sub = {
        product: code,
        supplier: 'Synthetic',
        type: 'ongoing',
        active: true,
        billingFrequency: 'monthly',
        amount: 12.34,
      };
      const intent = randomUUID();
      const revoke = () =>
        db
          .delete(rolePermissions)
          .where(
            and(
              inArray(rolePermissions.roleId, [memberRole, reviewerRole]),
              inArray(rolePermissions.permission, grants),
            ),
          );
      try {
        await db
          .insert(rolePermissions)
          .values(
            [memberRole, reviewerRole].flatMap((roleId) =>
              grants.map((permission) => ({ roleId, permission })),
            ),
          );
        const id = await same('POST', 'subscriptions', sub, intent);
        const retry = await callTool(writer, 'praetor_save_subscription', {
          subscription: sub,
          idempotencyKey: intent,
        });
        expect(retry.body.result.structuredContent.body).toEqual({ id });
        expect((await api('POST', 'subscriptions', { ...sub, active: false }, intent)).status).toBe(
          409,
        );
        expect((await api('POST', 'subscriptions', sub, intent, other)).body.id).not.toBe(id);
        expect(await same('POST', 'subscriptions', sub)).not.toBe(id);
        expect(
          await db.$count(internalSubscriptions, eq(internalSubscriptions.product, code)),
        ).toBe(3);
        const path = 'subscriptions/' + id;
        await same('PUT', path, { ...sub, version: 1, active: false });
        expect((await api('PUT', path, { ...sub, version: 1 }, randomUUID())).status).toBe(409);
        const opt = { kind: 'type', name: code, active: true, scope: 'personal' };
        const type = await same('POST', 'options', opt);
        await same('PUT', 'options/' + type, { ...opt, version: 1, name: code + '2' });
        await same('DELETE', 'options/' + type, { scope: 'personal', version: 2 });
        const flagId = await same('POST', 'options', { name: code, active: true, kind: 'flag' });
        const fp = 'people/' + ownerId + '/flags/' + flagId;
        const key = randomUUID();
        const on = { enabled: true, version: 0 };
        await same('PUT', fp, on, key);
        const directory = await request<{
          people: { id: string; flagVersions: Record<string, number> }[];
        }>('/api/inventory/assets?scope=personal', { headers: member });
        expect(directory.body.people.find((p) => p.id === ownerId)?.flagVersions[flagId]).toBe(1);
        expect((await api('PUT', fp, { enabled: true, version: 1 }, randomUUID())).status).toBe(
          200,
        );

        await same('PUT', fp, { enabled: false, version: 1 });
        expect((await api('PUT', fp, on, key)).status).toBe(200);
        expect((await api('PUT', fp, on, randomUUID())).status).toBe(409);
        expect(await db.$count(inventoryUserFlags, eq(inventoryUserFlags.flagId, flagId))).toBe(0);
        expect(
          await db.$count(
            auditLogs,
            and(eq(auditLogs.entityId, flagId), eq(auditLogs.action, 'inventory_flag.assigned')),
          ),
        ).toBe(1);
        const asset = {
          code,
          type: 'pc',
          placement: 'personal',
          effectiveOn: '2026-04-01',
          amount: 12.34,
          hasOsLicense: true,
        };
        const assetId = await same('POST', 'assets', asset);
        const failedKey = randomUUID();
        expect((await api('POST', 'assets', asset, failedKey)).status).toBe(409);
        expect(await db.$count(mutationReceipts, eq(mutationReceipts.key, failedKey))).toBe(0);
        const move = {
          target: { id: assetId, version: 1 },
          placement: 'internal',
          type: 'server',
          destination: 'Office',
          effectiveOn: '2026-04-02',
          idempotencyKey: randomUUID(),
        };
        const moveAsset = async () =>
          (await callTool(writer, 'praetor_move_asset', move)).body.result.structuredContent;
        expect((await moveAsset()).status).toBe(200);
        const assetPath = 'assets/' + assetId;
        const edit = {
          ...asset,
          type: 'server',
          placement: 'internal',
          effectiveOn: move.effectiveOn,
          destination: 'Office',
          version: 2,
          notes: 'edited',
        };
        await same('PUT', assetPath, edit);
        expect((await moveAsset()).status).toBe(200);
        const changes = await Promise.all(
          ['A', 'B'].map((destination) =>
            api('PUT', assetPath, { ...edit, destination, version: 3 }, randomUUID()),
          ),
        );
        expect(changes.map((r) => r.status).sort()).toEqual([200, 409]);
        const [current] = await db
          .select()
          .from(internalAssets)
          .where(eq(internalAssets.id, assetId));
        expect(current).toMatchObject({
          version: 4,
          notes: 'edited',
          amount: '12.34',
          hasOsLicense: true,
        });
        expect(await db.$count(assetHistory, eq(assetHistory.assetId, assetId))).toBe(3);
        const rows = Array.from({ length: 198 }, (_, i) => ({ code, employee: 'Person ' + i }));
        const batch = randomUUID();
        const [a, b] = await Promise.all([
          api('POST', 'archive', { rows }, batch),
          api('POST', 'archive', { rows: rows.toReversed() }, randomUUID(), other),
        ]);
        expect([a.status, b.status]).toEqual([201, 201]);
        expect(Number(a.body.inserted) + Number(b.body.inserted)).toBe(rows.length);
        expect(await api('POST', 'archive', { rows }, batch, second)).toEqual(a);
        expect(await db.$count(assetArchive, eq(assetArchive.code, code))).toBe(rows.length);
        await revoke();
        expect((await api('POST', 'subscriptions', sub, intent)).status).toBe(403);
      } finally {
        await revoke();
        await db.delete(assetArchive).where(eq(assetArchive.code, code));
        await db.delete(internalAssets).where(eq(internalAssets.code, code));
        await db.delete(internalSubscriptions).where(eq(internalSubscriptions.product, code));
        await db.delete(inventoryOptions).where(inArray(inventoryOptions.name, [code, code + '2']));
      }
    }, 30000);

    test('inventory archive imports unknown dates without changing stock or accounts', async () => {
      const path = '/api/inventory/archive';
      const code = prefix + '-legacy';
      const row = { code, employee: 'Ada Example' };
      const post = (rows: object[]) =>
        request(path, { method: 'POST', headers: member, payload: { rows } });
      const grants = [
        'inventory.assets.view',
        'inventory.assets.create',
        'hr.work_units_all.view',
        'access.tables.export',
      ];
      const grant = async (permissions: string[]) =>
        db
          .insert(rolePermissions)
          .values(permissions.map((permission) => ({ roleId: memberRole, permission })));
      try {
        await grant(grants.slice(0, 2));
        expect((await post([row])).status).toBe(403);
        expect((await request(path, { headers: member })).status).toBe(403);
        await grant(grants.slice(2));
        const count = await db.$count(users);
        for (const invalid of [
          { code: ' ' },
          { code: 123 },
          { code, placement: 'personal' },
          { code, userId: reviewerId },
          { code, effectiveOn: '0000-01-01' },
          { code, effectiveOn: '2025-02-29' },
          { code, effectiveOn: '2024-01-02', returnedOn: '2024-01-01' },
        ]) {
          expect((await post([row, invalid])).status).toBe(400);
        }
        const rows = [
          row,
          { code, returnedOn: '2020-02-29' },
          { code: code.toUpperCase(), employee: ' ada example ', effectiveOn: null },
        ];
        expect(
          (await callTool(reader, 'praetor_import_asset_archive', { rows })).body.result.isError,
        ).toBe(true);
        const result = await callTool<{
          status: number;
          body: { id: string; inserted: number; duplicates: number };
        }>(writer, 'praetor_import_asset_archive', { rows });
        expect(result.body.result.structuredContent).toMatchObject({
          status: 201,
          body: { inserted: 2, duplicates: 1 },
        });
        const batch = result.body.result.structuredContent.body.id;
        const persisted = await db
          .select()
          .from(assetArchive)
          .where(eq(assetArchive.batchId, batch));
        expect(persisted).toHaveLength(2);
        expect(persisted.every((item) => item.actorId === ownerId)).toBe(true);
        expect((await post(rows)).body).toMatchObject({ inserted: 0, duplicates: 3 });
        const list = await callTool<{ items: unknown[] }>(reader, 'praetor_list_asset_archive', {
          search: code,
        });
        expect(list.body.result.structuredContent.items).toHaveLength(2);
        expect(list.body.result.structuredContent.items).toContainEqual(
          expect.objectContaining({ ...row, effectiveOn: null, returnedOn: null }),
        );
        for (const offset of [0, 1, 2]) {
          const query = { search: code, limit: 1, offset };
          const api = await request<{ items: unknown[]; nextOffset: number | null }>(
            path + '?search=' + code + '&limit=1&offset=' + offset,
            { headers: member },
          );
          const page = await callTool(reader, 'praetor_list_asset_archive', query);
          expect(page.body.result.structuredContent).toMatchObject(api.body);
          const gateway = await callTool(reader, 'praetor_retrieve', { path, query });
          expect(gateway.body.result.structuredContent.body).toEqual(api.body);
          const csv = await callTool<{ nextOffset: number | null; csv: string }>(
            reader,
            'praetor_export_records',
            { resource: 'inventory/archive', ...query },
          );
          expect(csv.body.result.structuredContent.nextOffset).toBe(api.body.nextOffset);
          expect(csv.body.result.structuredContent.csv.includes(code)).toBe(offset < 2);
        }
        expect(await db.$count(users)).toBe(count);
        expect(await db.$count(internalAssets, eq(internalAssets.code, code))).toBe(0);
        expect(
          await db.$count(
            auditLogs,
            and(eq(auditLogs.entityId, batch), eq(auditLogs.action, 'asset_archive.imported')),
          ),
        ).toBe(1);
      } finally {
        await db.delete(assetArchive).where(inArray(assetArchive.code, [code, code.toUpperCase()]));
        await db
          .delete(rolePermissions)
          .where(
            and(
              eq(rolePermissions.roleId, memberRole),
              inArray(rolePermissions.permission, grants),
            ),
          );
      }
    }, 15000);

    test('dedicated document tools preserve REST projections and scoped project counts', async () => {
      const orders = await callTool<{ clientOrders: unknown[]; supplierOrders: unknown[] }>(
        reader,
        'praetor_list_orders',
      );
      const api = await request<unknown[]>('/api/clients-orders', { headers: member });
      expect(orders.body.result.structuredContent.clientOrders).toEqual(api.body);
      expect(orders.body.result.structuredContent.supplierOrders).toEqual([]);
      const quotes = await callTool<{ clientQuotes: unknown[]; supplierQuotes: unknown[] }>(
        reader,
        'praetor_list_quotes',
      );
      expect(quotes.body.result.structuredContent.supplierQuotes).toEqual(
        (await request<unknown[]>('/api/sales/supplier-quotes', { headers: member })).body,
      );
      expect(quotes.body.result.structuredContent.clientQuotes).toEqual([]);
    });

    test('business catalog excludes privileged operations and exposes scoped contracts', async () => {
      const result = await callTool<{ operations: { method: string; path: string }[] }>(
        writer,
        'praetor_list_api_operations',
        { limit: 500 },
      );
      const matrix = await readFile(
        new URL('../../../docs/mcp-coverage.md', import.meta.url),
        'utf8',
      );
      const rows = matrix
        .split('\n')
        .filter((line) => line.startsWith('| ') && line.includes('`/api/'))
        .map((line) => line.split(' | '));
      const key = (method: string, path: string) => method.toUpperCase() + ' ' + path;
      const documented = rows.map(([, method, path]) => key(method, path.slice(1, -1)));
      const spec = app?.swagger() as unknown as { paths: Record<string, Record<string, object>> };
      const live = Object.entries(spec.paths).flatMap(([path, methods]) =>
        Object.keys(methods).map((method) => key(method, path)),
      );
      expect(documented.sort()).toEqual(live.sort());
      const allowed = rows
        .filter((row) => !row[4].startsWith('excluded'))
        .map(([, method, path]) => key(method, path.slice(1, -1)));
      expect(
        result.body.result.structuredContent.operations
          .map(({ method, path }) => key(method, path))
          .sort(),
      ).toEqual(allowed.sort());
      // Compare each wire contract, including path/query parameters, request and response
      // schemas. Exercise the matched bearer guard even for operations hidden from discovery.
      for (const [, method, template, , access] of rows) {
        const path = template.slice(1, -1);
        const label = key(method, path);
        const described = await callTool<Record<string, unknown>>(
          reader,
          'praetor_describe_operation',
          { method, path },
        );
        expect(described.status, label).toBe(200);
        if (access.startsWith('excluded')) {
          expect(described.body.result.isError, label).toBe(true);
          const response = await fetch(origin + path.replace(/\{[^}]+\}/g, 'fixture'), {
            method,
            headers: { authorization: 'Bearer ' + writer },
            redirect: 'manual',
          });
          expect(response.status, label).toBe(403);
          expect(await response.json(), label).toMatchObject({ errorCode: 'mcp_operation_denied' });
          continue;
        }
        const { scope, tool, ...contract } = described.body.result.structuredContent;
        expect(scope, label).toBe(
          access === 'GET' || access === 'query POST' ? 'read_only' : 'full',
        );
        expect(tool, label).toBe(
          access === 'GET'
            ? 'praetor_retrieve'
            : access === 'write'
              ? 'praetor_mutate'
              : access === 'query POST'
                ? 'praetor_time_report'
                : path === '/api/branding/logo'
                  ? 'praetor_upload_branding_logo'
                  : 'praetor_upload_supplier_quote_attachment',
        );
        expect(contract, label).toEqual({
          ...spec.paths[path][method.toLowerCase()],
          method,
          path,
        });
      }
      const page = await callTool<{ operations: unknown[] }>(
        reader,
        'praetor_list_api_operations',
        { offset: 1, limit: 3 },
      );
      expect(page.body.result.structuredContent.operations).toEqual(
        result.body.result.structuredContent.operations.slice(1, 4),
      );
      const mixed = await callTool(writer, 'praetor_bulk_retrieve', {
        requests: [{ path: '/api/clients' }, { path: '/api/settings/mcp-tokens' }],
      });
      expect(mixed.body.result.structuredContent).toMatchObject({
        results: [{ status: 200 }, { status: 403, body: { errorCode: 'mcp_operation_denied' } }],
      });
      const blockedWrite = await callTool(writer, 'praetor_mutate', {
        method: 'PUT',
        path: '/api/users/' + ownerId + '/roles',
        body: {},
      });
      expect(blockedWrite.body.result.structuredContent).toMatchObject({
        status: 403,
        body: { errorCode: 'mcp_operation_denied' },
      });
      expect(
        (
          await callTool(writer, 'praetor_describe_operation', {
            method: 'POST',
            path: '/api/webhooks/',
          })
        ).body.result.isError,
      ).toBe(true);
    }, 60000);

    test('business search filters only visible fields, export and CRM writes enforce live grants', async () => {
      const args = { resource: 'clients', search: prefix };
      const id = prefix + '-crm';
      const grants = [
        'crm.clients_all.view',
        'crm.clients.view',
        'access.tables.export',
        'crm.clients.create',
        'crm.clients.import',
      ];
      await db
        .insert(clients)
        .values({ id, name: '=X,"' + prefix, description: 'hidden-' + prefix });
      try {
        expect((await callTool(reader, 'praetor_export_records', args)).body.result.isError).toBe(
          true,
        );
        expect(
          (await callTool(reader, 'praetor_import_crm', { resource: 'clients', rows: [{}] })).body
            .result.isError,
        ).toBe(true);
        expect(
          (
            await callTool(reader, 'praetor_search_records', {
              resource: 'clients',
              search: 'hidden-' + prefix,
            })
          ).body.result.structuredContent,
        ).toMatchObject({ items: [], total: 0 });
        await db
          .insert(rolePermissions)
          .values(grants.map((permission) => ({ roleId: memberRole, permission })));
        const search = await callTool(reader, 'praetor_search_records', { ...args, id });
        expect(search.body.result.structuredContent).toMatchObject({
          items: [{ id, name: '=X,"' + prefix }],
          total: 1,
          nextOffset: null,
        });
        const csv = await callTool<{ csv: string }>(reader, 'praetor_export_records', {
          ...args,
          id,
        });
        expect(csv.body.result.structuredContent.csv).toContain(`"'=X,""${prefix}"`);
        const rows = [{}];
        const imported = await callTool(writer, 'praetor_import_crm', {
          resource: 'clients',
          rows,
        });
        const api = await request('/api/clients/bulk', {
          method: 'POST',
          headers: member,
          payload: { clients: rows },
        });
        expect(imported.body.result.structuredContent).toMatchObject({
          status: api.status,
          body: api.body,
        });
        expect(imported.body.result.structuredContent).toMatchObject({
          status: 200,
          body: {
            summary: { total: 1, succeeded: 0, failed: 1 },
            results: [{ index: 0, success: false }],
          },
        });
        const invalid = await callTool(writer, 'praetor_save_crm_record', {
          resource: 'clients',
          record: {},
        });
        expect(invalid.body.result.isError).toBe(true);
        expect(invalid.body.result.structuredContent.status).toBe(400);
      } finally {
        await db.delete(clients).where(eq(clients.id, id));
        await db
          .delete(rolePermissions)
          .where(
            and(
              eq(rolePermissions.roleId, memberRole),
              inArray(rolePermissions.permission, grants),
            ),
          );
      }
    });

    test('sent totals follow order access, discounts and live status without exposing lines', async () => {
      const path = '/api/accounting/supplier-orders/sent-totals';
      const permission = 'accounting.supplier_orders.view';
      const supplierId = prefix;
      const order = { supplierId, supplierName: prefix, status: 'sent' };
      const line = {
        productName: prefix,
        unitPrice: '10.01',
        discount: '10',
        legacyDiscountRounding: false,
      };
      const totals = () =>
        request<{ supplierId: string; total: number }[]>(path, { headers: member });
      const mcpTotals = async () =>
        (await callTool(reader, 'praetor_retrieve', { path })).body.result.structuredContent;
      expect((await request(path)).status).toBe(401);
      expect((await totals()).status).toBe(403);
      expect((await mcpTotals()).status).toBe(403);
      try {
        await db.insert(rolePermissions).values({ roleId: memberRole, permission });
        await db.insert(suppliers).values({ id: supplierId, name: prefix });
        await db.insert(supplierSales).values([
          { ...order, id: prefix, discount: '12', discountType: 'currency' },
          { ...order, id: prefix + '-2', discount: '50', status: 'draft' },
        ]);
        await db.insert(supplierSaleItems).values([
          { ...line, id: prefix, saleId: prefix, quantity: '100', durationMonths: 12 },
          { ...line, id: prefix + '-2', saleId: prefix + '-2', unitPrice: '100' },
          { ...line, id: prefix + '-3', saleId: prefix + '-2', unitPrice: '200' },
        ]);
        const read = async () => {
          const result = await totals();
          expect(result.status).toBe(200);
          expect(await mcpTotals()).toMatchObject({ status: 200, body: result.body });
          return result.body.filter((row) => row.supplierId === supplierId);
        };
        expect(await read()).toEqual([{ supplierId, total: 10798.8 }]);
        await db
          .update(supplierSales)
          .set({ status: 'sent' })
          .where(eq(supplierSales.id, prefix + '-2'));
        expect(await read()).toEqual([{ supplierId, total: 10933.8 }]);
        const orders = await callTool<{ supplierOrders: { supplierId: string }[] }>(
          reader,
          'praetor_list_orders',
        );
        expect(
          orders.body.result.structuredContent.supplierOrders.filter(
            (row) => row.supplierId === supplierId,
          ),
        ).toHaveLength(2);
      } finally {
        await db.delete(supplierSales).where(eq(supplierSales.supplierId, supplierId));
        await db.delete(suppliers).where(eq(suppliers.id, supplierId));
        await db
          .delete(rolePermissions)
          .where(
            and(eq(rolePermissions.roleId, memberRole), eq(rolePermissions.permission, permission)),
          );
      }
      expect((await totals()).status).toBe(403);
      expect((await mcpTotals()).status).toBe(403);
    });

    test('supplier import, update and deletion respect masked searches and live role changes', async () => {
      const grants = [
        'crm.suppliers.create',
        'crm.suppliers.import',
        'crm.suppliers_all.update',
        'crm.suppliers_all.delete',
      ];
      const resource = 'suppliers';
      const row = {
        supplierCode: prefix,
        vatNumber: prefix,
        name: prefix,
        pec: 'legal@example.test',
        iban: 'it60 x054 2811 1010 0000 0123 456',
        website: 'https://example.test/vendor',
        notes: 'confidential-' + prefix,
      };
      try {
        await db
          .insert(rolePermissions)
          .values(grants.map((permission) => ({ roleId: memberRole, permission })));
        const imported = await callTool(writer, 'praetor_import_crm', {
          resource,
          rows: [row, {}],
        });
        expect(imported.body.result.structuredContent).toMatchObject({
          status: 200,
          body: { summary: { total: 2, succeeded: 1, failed: 1 } },
        });
        const visible = await callTool<{
          items: { id: string; name: string; isDisabled: boolean }[];
        }>(reader, 'praetor_search_records', { resource, search: prefix });
        const [{ id }] = visible.body.result.structuredContent.items;
        expect(visible.body.result.structuredContent.items).toEqual([
          { id, name: prefix, isDisabled: false },
        ]);
        expect(
          (await callTool(reader, 'praetor_search_records', { resource, search: row.notes })).body
            .result.structuredContent,
        ).toMatchObject({ items: [], total: 0 });
        expect(
          (await callTool(reader, 'praetor_delete_crm_record', { resource, id })).body.result
            .isError,
        ).toBe(true);
        for (const search of [row.pec, row.website, 'IT60X0542811101000000123456']) {
          expect(
            (await callTool(reader, 'praetor_search_records', { resource, search })).body.result
              .structuredContent,
          ).toMatchObject({ items: [], total: 0 });
        }
        const extra = ['crm.suppliers_all.view', 'access.tables.export'];
        grants.push(...extra);
        await db
          .insert(rolePermissions)
          .values(extra.map((permission) => ({ roleId: memberRole, permission })));
        const details = { pec: row.pec, website: row.website, iban: 'IT60X0542811101000000123456' };
        const api = await request<{ id: string }[]>('/api/suppliers', { headers: member });
        const stored = api.body.find((item) => item.id === id);
        expect(stored).toMatchObject(details);
        const byId = async () =>
          (await callTool<{ items: unknown[] }>(reader, 'praetor_search_records', { resource, id }))
            .body.result.structuredContent.items;
        expect(await byId()).toEqual([stored]);
        const csv = await callTool<{ csv: string }>(reader, 'praetor_export_records', {
          resource,
          id,
        });
        for (const value of Object.values(details))
          expect(csv.body.result.structuredContent.csv).toContain(value);
        for (const invalid of [
          { pec: 123 },
          { iban: 'invalid' },
          { website: 'https://a:b@example.test' },
        ]) {
          const record = { name: 'must not persist', ...invalid };
          const direct = await request('/api/suppliers/' + id, {
            headers: member,
            method: 'PUT',
            payload: record,
          });
          expect(direct.status).toBe(400);
          const rejected = await callTool(writer, 'praetor_save_crm_record', {
            resource,
            id,
            record,
          });
          expect(rejected.body.result.structuredContent).toMatchObject({
            status: 400,
            body: direct.body,
          });
          expect(await byId()).toEqual([stored]);
        }
        const change = {
          resource,
          id,
          record: {
            name: prefix + ' updated',
            website: null,
            expected: { name: row.name, website: row.website },
          },
        };
        expect(
          (await callTool(writer, 'praetor_save_crm_record', change)).body.result.structuredContent
            .status,
        ).toBe(200);
        expect(
          (await callTool(reader, 'praetor_search_records', { resource, id })).body.result
            .structuredContent,
        ).toMatchObject({
          items: [
            { id, name: change.record.name, website: null, pec: details.pec, iban: details.iban },
          ],
        });
        expect(
          (await callTool(writer, 'praetor_delete_crm_record', { resource, id })).body.result
            .structuredContent.status,
        ).toBe(204);
        expect(
          (await callTool(reader, 'praetor_search_records', { resource, id })).body.result
            .structuredContent,
        ).toMatchObject({ items: [] });
        const audit = await db
          .select({ action: auditLogs.action, actor: auditLogs.userId })
          .from(auditLogs)
          .where(eq(auditLogs.entityId, id));
        for (const action of ['supplier.created', 'supplier.updated', 'supplier.deleted'])
          expect(audit).toContainEqual({ action, actor: ownerId });
      } finally {
        await db.delete(suppliers).where(eq(suppliers.supplierCode, prefix));
        await db
          .delete(rolePermissions)
          .where(
            and(
              eq(rolePermissions.roleId, memberRole),
              inArray(rolePermissions.permission, grants),
            ),
          );
      }
    });

    test('advertises the domain tools through MCP discovery', async () => {
      const discovery = await request<{ result: { tools: Array<{ name: string }> } }>('/api/mcp', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${reader}`,
          accept: 'application/json, text/event-stream',
          'mcp-protocol-version': '2025-06-18',
        },
        payload: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
      });
      expect(discovery.status).toBe(200);
      const registered = discovery.body.result.tools.map((tool) => tool.name).sort();
      for (const language of ['', 'en/']) {
        const docs = await readFile(
          new URL(
            '../../../docs-site/src/content/docs/' + language + 'ai-reporting.md',
            import.meta.url,
          ),
          'utf8',
        );
        const names = Array.from(docs.matchAll(/^- `(praetor_\w+)`$/gm), (match) => match[1]);
        expect(names.sort()).toEqual(registered);
      }
      expect(discovery.body.result.tools.map((tool) => tool.name)).toEqual(
        expect.arrayContaining([
          'praetor_describe_operation',
          'praetor_search_records',
          'praetor_export_records',
          'praetor_import_crm',
          'praetor_save_crm_record',
          'praetor_delete_crm_record',
          'praetor_my_inventory',
          'praetor_mark_all_notifications_read',
          'praetor_list_assets',
          'praetor_get_asset',
          'praetor_asset_history',
          'praetor_list_asset_archive',
          'praetor_import_asset_archive',
          'praetor_save_asset',
          'praetor_move_asset',
          'praetor_list_subscriptions',
          'praetor_save_subscription',
          'praetor_inventory_directory',
          'praetor_save_inventory_option',
          'praetor_delete_asset_type',
          'praetor_set_user_flag',
          'praetor_retrieve',
          'praetor_mutate',
          'praetor_time_report',
          'praetor_upload_supplier_quote_attachment',
          'praetor_download_supplier_quote_attachment',
          'praetor_upload_branding_logo',
        ]),
      );
    });

    test('personal inventory isolates current assignments and flags across HTTP and MCP', async () => {
      const own = 'inventory.own_assets.view';
      const path = '/api/inventory';
      const other = await signIn(reviewerId);
      const get = (suffix: string, headers = member) => request(path + suffix, { headers });
      const assets = '/me/assets';
      const grant = async (roleId: string, ...permissions: string[]) =>
        db
          .insert(rolePermissions)
          .values(permissions.map((permission) => ({ roleId, permission })));
      const revoke = async (roleId: string, ...permissions: string[]) =>
        db
          .delete(rolePermissions)
          .where(
            and(
              eq(rolePermissions.roleId, roleId),
              inArray(rolePermissions.permission, permissions),
            ),
          );
      const id = (suffix: string) => prefix + '-own-' + suffix;
      const effectiveOn = '2026-01-05';
      const record = {
        type: 'pc',
        placement: 'personal' as const,
        effectiveOn,
        supplier: 'Private supplier',
        amount: '590.00',
        notes: 'Private notes',
        invoiceNumber: 'Private invoice',
      };
      const ids = ['A', 'B', 'C', 'D', 'E'].map(id);
      const flags = ['X', 'Y', 'Z'].map(id);
      const mcp = async (token: string, tool: string, args: Record<string, unknown> = {}) => {
        const result = (await callTool<Record<string, unknown>>(token, tool, args)).body.result;
        expect(result.isError).not.toBe(true);
        return result.structuredContent;
      };
      const list = (args: Record<string, unknown> = {}, token = reader) =>
        mcp(token, 'praetor_list_assets', args);
      const asset = (code: string) => ({
        id: id(code),
        code: id(code),
        type: 'pc',
        typeName: 'PC',
        brand: null,
        model: null,
        serial: null,
        effectiveOn,
        warrantyUntil: null,
      });
      const flag = (key: string) => ({ id: id(key), name: id(key), active: key !== 'Y' });
      const ownFlags = [flag('X'), flag('Y')];
      const view = 'inventory.assets.view';
      const edit = 'inventory.assets.update';
      const subscriptions = 'inventory.subscriptions.view';
      const catalog = 'inventory.catalog.update';
      try {
        expect((await get(assets)).status).toBe(403);
        expect((await callTool(reader, 'praetor_list_assets')).body.result.isError).toBe(true);
        await db.insert(internalAssets).values(
          ids.map((key, i) => ({
            ...record,
            id: key,
            code: key,
            userId: [ownerId, ownerId, reviewerId, null, null][i],
            type: i === 4 ? 'server' : 'pc',
            placement: i === 4 ? ('internal' as const) : ('personal' as const),
          })),
        );
        await db
          .insert(inventoryOptions)
          .values(
            flags.map((key, i) => ({ id: key, name: key, kind: 'flag' as const, active: i !== 1 })),
          );
        await db
          .insert(inventoryUserFlags)
          .values(flags.map((flagId, i) => ({ flagId, userId: i === 2 ? reviewerId : ownerId })));
        await grant(memberRole, own);
        await grant(reviewerRole, own);
        const page = await get(assets + '?limit=1');
        expect(page.status).toBe(200);
        expect(page.body).toEqual({ assets: [asset('A')], flags: ownFlags, nextOffset: 1 });
        expect((await get(assets + '?limit=1&offset=1')).body).toEqual({
          assets: [asset('B')],
          flags: ownFlags,
          nextOffset: null,
        });
        expect((await get(assets + '?search=' + id('C'))).body).toMatchObject({
          assets: [],
          nextOffset: null,
        });
        expect((await get(assets + '?userId=' + reviewerId)).body).toMatchObject({ assets: [] });
        expect((await get(assets + '?expiry=expired')).body).toMatchObject({ assets: [] });
        expect((await get(assets + '?limit=51')).status).toBe(400);
        expect((await get(assets, other)).body).toEqual({
          assets: [asset('C')],
          flags: [flag('Z')],
          nextOffset: null,
        });
        expect((await get(assets + '/' + id('A'))).body).toEqual(asset('A'));
        const hidden = await get(assets + '/' + id('C'));
        expect(hidden.status).toBe(404);
        expect(hidden.body).toEqual((await get(assets + '/' + id('missing'))).body);
        for (const suffix of [
          '/assets',
          '/types?scope=personal',
          '/subscriptions',
          '/assets/' + id('A') + '/history',
          '/assets/' + id('C') + '/history',
        ]) {
          expect((await get(suffix)).status).toBe(403);
        }
        const readFlags = (token: string) =>
          mcp(token, 'praetor_inventory_directory', { kind: 'flag' });
        expect((await readFlags(reader)).items).toEqual(ownFlags);
        expect((await readFlags(denied)).items).toEqual([flag('Z')]);
        expect(await list({ limit: 1 })).toMatchObject({ items: [asset('A')], nextOffset: 1 });
        expect(await list({ limit: 1, offset: 1 })).toMatchObject({
          items: [asset('B')],
          nextOffset: null,
        });
        expect((await list({}, denied)).items).toEqual([asset('C')]);
        for (const filter of [
          { id: id('C') },
          { search: id('D') },
          { userId: reviewerId },
          { available: true },
          { placement: 'internal' },
          { type: 'sim' },
          { expiry: 'soon' },
        ]) {
          expect(await list(filter)).toMatchObject({ items: [], nextOffset: null });
        }
        const detail = (key: string, token = reader) =>
          callTool<{ asset: unknown }>(token, 'praetor_get_asset', { id: id(key) });
        expect((await detail('A')).body.result.structuredContent).toEqual({ asset: asset('A') });
        expect((await detail('C')).body.result.isError).toBe(true);
        expect((await detail('C')).body.result.content).toEqual(
          (await detail('missing')).body.result.content,
        );
        const target = { id: id('C'), version: 1 };
        const update = {
          placement: 'personal',
          effectiveOn,
          userId: ownerId,
          code: id('C'),
          type: 'pc',
        };
        const setFlag = { userId: reviewerId, flagId: id('X'), enabled: true };
        const option = { kind: 'flag', name: id('F'), active: true };
        for (const [tool, args] of [
          ['praetor_inventory_directory', { kind: 'people' }],
          ['praetor_inventory_directory', { kind: 'type', scope: 'personal' }],
          ['praetor_inventory_directory', { kind: 'recipient' }],
          ['praetor_asset_history', { id: id('A') }],
          ['praetor_list_subscriptions', {}],
          ['praetor_move_asset', { target, placement: 'personal', effectiveOn, userId: ownerId }],
          ['praetor_save_asset', { target, asset: update }],
          ['praetor_set_user_flag', setFlag],
          ['praetor_save_inventory_option', option],
        ] as const) {
          expect((await callTool(writer, tool, args)).body.result.isError, tool).toBe(true);
        }
        await grant(memberRole, catalog, edit);
        for (const [url, method, payload] of [
          ['/assets', 'POST', update],
          ['/assets/' + id('C'), 'PUT', { ...update, version: 1 }],
          ['/options', 'POST', option],
          ['/people/' + reviewerId + '/flags/' + id('X'), 'PUT', { enabled: true }],
        ] as const) {
          expect((await request(path + url, { headers: member, method, payload })).status).toBe(
            403,
          );
        }
        expect(
          (await callTool(writer, 'praetor_save_inventory_option', option)).body.result.isError,
        ).toBe(true);
        await grant(memberRole, subscriptions);
        expect((await get('/subscriptions')).status).toBe(200);
        expect((await get('/assets')).status).toBe(403);
        expect((await mcp(reader, 'praetor_list_subscriptions')).items).toBeArray();
        await revoke(memberRole, subscriptions, catalog, edit);
        await grant(reviewerRole, view);
        expect((await get('/assets', other)).body).toMatchObject({
          assets: expect.arrayContaining([expect.objectContaining({ id: id('A'), amount: 590 })]),
        });
        expect((await list({ id: id('A') }, denied)).items).toMatchObject([
          { id: id('A'), amount: 590 },
        ]);
        expect((await mcp(denied, 'praetor_my_inventory')).body).toEqual(
          (await get(assets, other)).body,
        );
        expect((await list({ scope: 'internal' }, denied)).items).not.toContainEqual(
          expect.objectContaining({ id: id('A') }),
        );
        const move = (version: number, userId: string | null) =>
          request(path + '/assets/' + id('A'), {
            method: 'PUT',
            headers: other,
            payload: { ...update, code: id('A'), version, userId },
          });
        expect((await move(1, reviewerId)).status).toBe(403);
        await grant(reviewerRole, edit);
        expect((await move(1, reviewerId)).status).toBe(200);
        await revoke(reviewerRole, edit, view);
        expect((await get(assets + '/' + id('A'))).status).toBe(404);
        expect((await detail('A')).body.result.isError).toBe(true);
        expect((await list()).items).toEqual([asset('B')]);
        expect((await get(assets, other)).body).toEqual({
          assets: [asset('A'), asset('C')],
          flags: [flag('Z')],
          nextOffset: null,
        });
        expect((await detail('A', denied)).body.result.structuredContent).toEqual({
          asset: asset('A'),
        });
        expect((await get('/assets/' + id('A') + '/history', other)).status).toBe(403);
        expect(
          (await callTool(denied, 'praetor_asset_history', { id: id('A') })).body.result.isError,
        ).toBe(true);
        await grant(reviewerRole, view, edit);
        expect((await move(2, null)).status).toBe(200);
        await revoke(reviewerRole, edit, view);
        expect((await get(assets + '/' + id('A'), other)).status).toBe(404);
        expect((await detail('A', denied)).body.result.isError).toBe(true);
        await revoke(memberRole, own);
        expect((await get(assets)).status).toBe(403);
        expect((await get(assets + '/' + id('B'))).status).toBe(403);
        expect((await callTool(reader, 'praetor_list_assets')).body.result.isError).toBe(true);
        expect((await detail('B')).body.result.isError).toBe(true);
        expect(
          (await callTool(writer, 'praetor_inventory_directory', { kind: 'flag' })).body.result
            .isError,
        ).toBe(true);
      } finally {
        await revoke(memberRole, own, subscriptions, catalog, edit);
        await revoke(reviewerRole, own, view, edit);
        await db.delete(internalAssets).where(inArray(internalAssets.id, ids));
        await db.delete(inventoryUserFlags).where(inArray(inventoryUserFlags.flagId, flags));
        await db
          .delete(inventoryOptions)
          .where(inArray(inventoryOptions.name, [...flags, id('F')]));
      }
    }, 15000);

    test('MCP inventory enforces live permissions, user visibility and audited transitions', async () => {
      const grants = [
        'inventory.assets.view',
        'inventory.assets.create',
        'inventory.assets.update',
        'inventory.catalog.update',
        'inventory.subscriptions.view',
        'inventory.subscriptions.create',
        'inventory.subscriptions.update',
        'inventory.assets.add_type',
        'inventory.assets.edit_type',
        'inventory.assets.remove_type',
      ];
      const assetCode = prefix + '-mcp';
      const effectiveOn = '2026-04-15';
      const names = ['type', 'flag', 'recipient', 'renamed'].map((kind) => assetCode + '-' + kind);
      const list = async (tool: string, args: Record<string, unknown> = {}) => {
        const response = await callTool<{
          items: Record<string, unknown>[];
          nextOffset: number | null;
        }>(reader, tool, args);
        expect(response.body.result.isError).not.toBe(true);
        return response.body.result.structuredContent;
      };
      const change = async (
        tool: string,
        args: Record<string, unknown>,
        status: number,
        token = writer,
      ) => {
        const response = await callTool<{ status: number; body: { id: string } }>(
          token,
          tool,
          args,
        );
        expect(response.body.result.structuredContent.status).toBe(status);
        expect(Boolean(response.body.result.isError)).toBe(status >= 400);
        return response.body.result.structuredContent.body.id;
      };
      const grant = async (roleId: string, permissions: string[]) =>
        db
          .insert(rolePermissions)
          .values(permissions.map((permission) => ({ roleId, permission })));
      const option = (kind: string, name: string) =>
        change(
          'praetor_save_inventory_option',
          { kind, name, active: true, ...(kind === 'type' ? { scope: 'personal' } : {}) },
          201,
        );
      try {
        expect((await callTool(reader, 'praetor_list_assets')).body.result.isError).toBe(true);
        await grant(memberRole, grants.slice(0, 1));
        const internal = { kind: 'type', scope: 'internal', active: true, name: names[0] };
        const remove = (id: string, scope: string, version = 1) => ({
          target: { id, version },
          scope,
        });
        await change('praetor_delete_asset_type', remove('server', 'internal'), 403);
        const base = {
          code: assetCode,
          type: 'pc',
          placement: 'personal',
          effectiveOn,
          warrantyUntil: '2000-12-31',
          amount: 812.54,
        };
        await change('praetor_save_asset', { asset: base }, 403);
        await change(
          'praetor_save_inventory_option',
          { kind: 'flag', name: names[1], active: true },
          403,
        );
        expect(
          (await callTool(reader, 'praetor_list_assets', { limit: 51 })).body.result.isError,
        ).toBe(true);
        expect((await callTool(reader, 'praetor_list_subscriptions')).body.result.isError).toBe(
          true,
        );
        await grant(memberRole, grants.slice(1, 7));
        await change('praetor_save_inventory_option', internal, 403);
        await change('praetor_delete_asset_type', remove('server', 'internal'), 403);
        await grant(memberRole, grants.slice(7));
        const type = await option('type', names[0]);
        const unused = await change('praetor_save_inventory_option', internal, 201);
        await change('praetor_save_inventory_option', internal, 409);
        const catalog = async (query: string) => {
          const { body } = await request<{
            catalog: { id: string; kind: string; scope: string | null }[];
          }>('/api/inventory/assets' + query, { headers: member });
          return body.catalog.filter((o) => o.kind === 'type');
        };
        expect(await catalog('')).toEqual([]);
        const internalTypes = await catalog('?scope=internal');
        expect(internalTypes.every((o) => o.scope === 'internal')).toBe(true);
        expect(internalTypes.map((o) => o.id)).toContain(unused);
        const personalTypes = await catalog('?scope=personal');
        expect(personalTypes.every((o) => o.scope === 'personal')).toBe(true);
        expect(personalTypes.map((o) => o.id)).toContain(type);
        await change(
          'praetor_save_inventory_option',
          { ...internal, target: { id: type, version: 1 }, name: 'Wrong' },
          409,
        );
        await change('praetor_delete_asset_type', remove(type, 'internal'), 409);
        await change('praetor_delete_asset_type', remove(unused, 'internal', 2), 409);
        await change('praetor_save_asset', { asset: { ...base, type: unused } }, 400);
        const types = (query: string) =>
          request('/api/inventory/types' + query, { headers: member });
        expect((await types('')).status).toBe(400);
        expect((await types('?scope=personal&limit=51')).status).toBe(400);
        expect((await types('?scope=internal&limit=1')).body).toMatchObject({
          items: [{ scope: 'internal' }],
          total: 5,
        });
        expect((await types('?scope=internal&limit=1&offset=5')).body).toMatchObject({
          items: [],
          total: 5,
        });
        const query = '?scope=internal&limit=1&search=%20MCP-TYP%20';
        expect((await types(query)).body).toMatchObject({
          items: [{ id: unused, scope: 'internal' }],
          total: 1,
        });
        expect((await types(query + '&offset=1')).body).toEqual({ items: [], total: 1 });
        expect((await types('?scope=personal&search=mcp-typ')).body).toMatchObject({
          items: [{ id: type, scope: 'personal' }],
          total: 1,
        });
        expect((await types('?scope=internal&search=%25')).body).toEqual({ items: [], total: 0 });
        expect((await types('?scope=internal&search=' + 'x'.repeat(101))).status).toBe(400);
        expect(
          (
            await list('praetor_inventory_directory', {
              kind: 'type',
              scope: 'internal',
              search: assetCode,
            })
          ).items,
        ).toMatchObject([{ id: unused }]);
        await db
          .update(inventoryOptions)
          .set({ active: false })
          .where(eq(inventoryOptions.id, unused));
        await change(
          'praetor_save_asset',
          { asset: { ...base, type: unused, placement: 'internal' } },
          400,
        );
        await change(
          'praetor_save_inventory_option',
          { ...internal, target: { id: unused, version: 1 } },
          200,
        );
        await change('praetor_delete_asset_type', remove(unused, 'internal', 2), 200);
        expect(
          (
            await list('praetor_inventory_directory', {
              kind: 'type',
              scope: 'internal',
              search: assetCode,
            })
          ).items,
        ).toEqual([]);
        expect(
          (await callTool(reader, 'praetor_inventory_directory', { kind: 'type' })).body.result
            .isError,
        ).toBe(true);
        await change(
          'praetor_save_inventory_option',
          { kind: 'type', name: names[0], active: true },
          400,
        );
        const flagId = await option('flag', names[1]);
        const recipientId = await option('recipient', names[2]);
        const flags = { userId: ownerId, flagId, enabled: true };
        await change('praetor_set_user_flag', { ...flags, userId: reviewerId }, 400);
        await change('praetor_set_user_flag', flags, 200);
        await change('praetor_set_user_flag', { ...flags, enabled: false }, 200);
        await change('praetor_set_user_flag', flags, 200);
        await change(
          'praetor_save_inventory_option',
          { target: { id: flagId, version: 1 }, kind: 'flag', active: false, name: names[1] },
          200,
        );
        const directory = await list('praetor_inventory_directory', { kind: 'people' });
        expect(directory.items).toMatchObject([{ id: ownerId, flagIds: [flagId] }]);
        expect(
          (
            await list('praetor_inventory_directory', {
              kind: 'type',
              scope: 'personal',
              search: assetCode,
            })
          ).items,
        ).toMatchObject([{ id: type }]);
        const asset = { ...base, type };
        const id = await change('praetor_save_asset', { asset }, 201);
        const blocked = await request('/api/inventory/options/' + type, {
          method: 'DELETE',
          headers: member,
          payload: { scope: 'personal', version: 1 },
        });
        expect(blocked).toMatchObject({ status: 409, body: { errorCode: 'typeInUse' } });
        await change('praetor_delete_asset_type', remove(flagId, 'personal'), 409);
        const second = { ...asset, code: assetCode + '-2' };
        await change('praetor_save_asset', { asset: second }, 201);
        const filters = { type, available: true, expiry: 'expired', limit: 1 };
        const first = await list('praetor_list_assets', filters);
        expect(first.items).toMatchObject([{ id }]);
        expect(first.nextOffset).toBe(1);
        expect((await list('praetor_list_assets', { ...filters, offset: 1 })).items).toMatchObject([
          second,
        ]);
        const move = (version: number, userId?: string) => ({
          target: { id, version },
          placement: 'personal',
          effectiveOn,
          userId,
        });
        for (const [tool, args] of [
          ['praetor_save_asset', { asset }],
          ['praetor_move_asset', move(1, ownerId)],
          [
            'praetor_save_inventory_option',
            { kind: 'type', name: names[0], scope: 'personal', active: true },
          ],
          ['praetor_delete_asset_type', { target: { id: type, version: 1 }, scope: 'personal' }],
          ['praetor_set_user_flag', flags],
        ] as const) {
          const result = await callTool(reader, tool, args);
          expect(result.body.result.isError).toBe(true);
          expect(result.body.result.content[0].text).toContain('read-only');
        }
        await change(
          'praetor_save_asset',
          { target: { id, version: 1 }, asset: { ...asset, model: 'Studio' } },
          200,
        );
        await change('praetor_move_asset', move(1, ownerId), 409);
        await change('praetor_move_asset', move(2, reviewerId), 400);
        await change('praetor_move_asset', move(2, ownerId), 200);
        expect((await list('praetor_list_assets', { type, available: false })).items).toMatchObject(
          [{ id }],
        );
        expect(
          (await list('praetor_list_assets', { userId: ownerId, search: 'studio' })).items,
        ).toMatchObject([{ id }]);
        const inaccessible = await callTool(denied, 'praetor_get_asset', { id });
        expect(inaccessible.body.result.isError).toBe(true);
        expect(JSON.stringify(inaccessible.body)).not.toContain('812.54');
        await grant(reviewerRole, grants.slice(0, 3));
        await change('praetor_move_asset', move(3, reviewerId), 200, denied);
        expect((await callTool(reader, 'praetor_get_asset', { id })).body.result.isError).toBe(
          true,
        );
        expect((await list('praetor_list_assets', { id })).items).toEqual([]);
        expect((await list('praetor_asset_history', { id })).items).toEqual([]);
        await change('praetor_move_asset', move(4), 200, denied);
        const transfer = {
          target: { id, version: 5 },
          effectiveOn,
          placement: 'transferred',
          recipientId,
        };
        await change('praetor_move_asset', transfer, 400);
        await change('praetor_move_asset', { ...transfer, type: 'server' }, 200);
        await change(
          'praetor_save_inventory_option',
          {
            target: { id: recipientId, version: 1 },
            kind: 'recipient',
            active: false,
            name: names[3],
          },
          200,
        );
        const searchAssets = (search: string) =>
          findAssets(
            { viewerId: ownerId, ...getUserVisibilityScope({ user: { permissions: grants } }) },
            { search, offset: 0, limit: 25 },
          );
        expect(await searchAssets(names[3])).toMatchObject([{ id, recipientName: names[3] }]);
        expect(await searchAssets(names[2])).toEqual([]);
        const detail = await callTool(reader, 'praetor_get_asset', { id });
        expect(detail.body.result.structuredContent).toMatchObject({
          asset: {
            id,
            version: 6,
            amount: 812.54,
            model: 'Studio',
            recipientName: names[3],
            destination: names[2],
          },
        });
        const history = await list('praetor_asset_history', { id });
        expect(history.items).toHaveLength(5);
        expect(history.items[0]).toMatchObject({ placement: 'transferred', destination: names[2] });
        expect(history.items[2]).toMatchObject({ assigned: true, userName: null, actorName: null });
        expect(JSON.stringify(history)).not.toContain(reviewerId);
        const subscription = {
          product: assetCode,
          supplier: 'Example',
          type: 'term',
          billingFrequency: 'annual',
          expiresOn: '2000-12-31',
          amount: 973.45,
          active: true,
        };
        expect(
          (await callTool(reader, 'praetor_save_subscription', { subscription })).body.result
            .content[0].text,
        ).toContain('read-only');
        await change(
          'praetor_save_subscription',
          { subscription: { ...subscription, type: 'perpetual' } },
          400,
        );
        const invalid = { ...subscription, active: null };
        const path = '/api/inventory/subscriptions';
        expect(
          (await callTool(writer, 'praetor_save_subscription', { subscription: invalid })).body
            .result.isError,
        ).toBe(true);
        const direct = await request(path, { method: 'POST', headers: member, payload: invalid });
        expect(direct.status).toBe(400);
        expect(direct.body).toMatchObject({ error: expect.stringContaining('active') });
        const generic = await callTool(writer, 'praetor_mutate', {
          method: 'POST',
          path,
          body: invalid,
        });
        expect(generic.body.result.structuredContent).toMatchObject({
          status: 400,
          body: direct.body,
        });
        expect((await list('praetor_list_subscriptions', { search: assetCode })).items).toEqual([]);
        const serviceId = await change('praetor_save_subscription', { subscription }, 201);
        const invalidEdit = await callTool(writer, 'praetor_mutate', {
          method: 'PUT',
          path: path + '/' + serviceId,
          body: { ...invalid, product: 'not saved', version: 1 },
        });
        expect(invalidEdit.body.result.structuredContent.status).toBe(400);
        const hidden = await callTool(denied, 'praetor_list_subscriptions', { id: serviceId });
        expect(hidden.body.result.isError).toBe(true);
        expect(JSON.stringify(hidden.body)).not.toContain('973.45');
        expect(
          (
            await list('praetor_list_subscriptions', {
              search: assetCode,
              active: true,
              expiry: 'expired',
            })
          ).items,
        ).toMatchObject([subscription]);
        await change(
          'praetor_save_subscription',
          {
            target: { id: serviceId, version: 1 },
            subscription: { ...subscription, active: false },
          },
          200,
        );
        expect(
          (await list('praetor_list_subscriptions', { id: serviceId, active: true })).items,
        ).toEqual([]);
        let version = 2;
        for (const [days, expiry] of [
          [0, 'soon'],
          [30, 'soon'],
          [31, 'later'],
          [null, 'none'],
        ] as const) {
          const date = new Date();
          if (days !== null) date.setDate(date.getDate() + days);
          const expiresOn = days === null ? null : formatLocalDateOnly(date);
          await change(
            'praetor_save_subscription',
            {
              target: { id: serviceId, version: version++ },
              subscription: { ...subscription, type: 'ongoing', expiresOn },
            },
            200,
          );
          expect(
            (await list('praetor_list_subscriptions', { id: serviceId, expiry })).items,
          ).toMatchObject([{ id: serviceId, expiresOn }]);
        }
        const events = await db.select().from(auditLogs).where(eq(auditLogs.userId, ownerId));
        for (const [entityId, action] of [
          [id, 'internal_asset.updated'],
          [flagId, 'inventory_flag.assigned'],
          [recipientId, 'inventory_option.updated'],
          [unused, 'inventory_option.deleted'],
          [serviceId, 'internal_subscription.updated'],
        ]) {
          expect(events).toContainEqual(expect.objectContaining({ entityId, action }));
        }
      } finally {
        await db
          .delete(internalAssets)
          .where(inArray(internalAssets.code, [assetCode, assetCode + '-2']));
        await db.delete(internalSubscriptions).where(eq(internalSubscriptions.product, assetCode));
        await db.delete(inventoryUserFlags).where(eq(inventoryUserFlags.userId, ownerId));
        await db.delete(inventoryOptions).where(inArray(inventoryOptions.name, names));
        await db
          .delete(rolePermissions)
          .where(
            and(
              inArray(rolePermissions.roleId, [memberRole, reviewerRole]),
              inArray(rolePermissions.permission, grants),
            ),
          );
      }
    }, 15000);

    test('MCP read-only time reports match browser JSON and CSV, role permissions and record scope', async () => {
      const definition = {
        periodPreset: 'custom',
        fromDate: entry.date,
        toDate: entry.date,
        userIds: [],
        clientId: null,
        projectIds: [],
        task: null,
        noteContains: '',
        fields: ['duration', 'note'],
        groupBy: ['date'],
        totalsOnly: false,
      };
      const created = await request<EntryResponse>('/api/entries', {
        headers: member,
        method: 'POST',
        payload: entry,
      });
      expect(created.status).toBe(201);
      try {
        const browser = await request('/api/reports/time-report/generate', {
          headers: member,
          method: 'POST',
          payload: definition,
        });
        expect(browser.status).toBe(200);
        expect(browser.body).toMatchObject({
          matchedEntryCount: 1,
          totals: { duration: entry.duration, cost: null },
        });
        const report = await callTool(reader, 'praetor_time_report', { definition });
        expect(report.body.result.structuredContent).toMatchObject({
          status: 200,
          body: browser.body,
        });
        const csv = await fetch(origin + '/api/reports/time-report/export.csv', {
          method: 'POST',
          headers: {
            ...member,
            origin: authConfiguration().origin,
            'content-type': 'application/json',
          },
          body: JSON.stringify({ definition, language: 'en' }),
        });
        expect(csv.status).toBe(200);
        const exported = await callTool(reader, 'praetor_time_report', {
          definition,
          format: 'csv',
          language: 'en',
        });
        expect(exported.body.result.structuredContent.body).toContain(
          `"Subtotal 1: ${entry.date}"`,
        );
        expect(exported.body.result.structuredContent.body).toBe(
          Buffer.from(await csv.arrayBuffer()).toString(),
        );
        const entries = await callTool<EntryListResponse>(reader, 'praetor_list_time_entries', {});
        const ownEntries = await request<EntryListResponse>('/api/entries', { headers: member });
        expect(ownEntries.body.entries).toHaveLength(1);
        expect(ownEntries.body.entries[0]).not.toHaveProperty('hourlyCost');
        expect(ownEntries.body.entries[0]).not.toHaveProperty('cost');
        expect(entries.body.result.structuredContent).toMatchObject({
          entries: ownEntries.body.entries,
        });
        const costReport = await callTool(reader, 'praetor_time_report', {
          definition: { ...definition, fields: ['cost'] },
        });
        expect(costReport.body.result.structuredContent.status).toBe(403);
        expect(
          (await callTool(denied, 'praetor_time_report', { definition })).body.result
            .structuredContent.status,
        ).toBe(403);

        const path = '/api/ril-drafts/2026-06';
        const own = await callTool(reader, 'praetor_retrieve', { path });
        expect(own.body.result.structuredContent.body).toEqual(
          (await request(path, { headers: member })).body,
        );
        const other = await callTool(reader, 'praetor_retrieve', {
          path,
          query: { userId: reviewerId },
        });
        expect(other.body.result.structuredContent.status).toBe(403);
        const write = await callTool(reader, 'praetor_mutate', {
          method: 'PUT',
          path,
          body: { rows: {} },
        });
        expect(write.body.result.isError).toBe(true);
        const tokenList = await callTool(reader, 'praetor_retrieve', {
          path: '/api/settings/mcp-tokens',
        });
        expect(tokenList.body.result.structuredContent.status).toBe(403);
        await db
          .delete(userRoles)
          .where(and(eq(userRoles.userId, ownerId), eq(userRoles.roleId, memberRole)));
        try {
          expect((await callTool(reader, 'praetor_time_report', { definition })).status).toBe(403);
        } finally {
          await db.insert(userRoles).values({ userId: ownerId, roleId: memberRole });
        }
      } finally {
        await db.delete(timeEntries).where(eq(timeEntries.id, created.body.id));
      }
    });

    test('revoking project economics also removes report totals, entry costs and CSV from a live read token', async () => {
      const permission = 'projects.economics.view';
      const grant = async (permission: string) =>
        db.insert(rolePermissions).values({ roleId: memberRole, permission });
      const revoke = async (permission: string) =>
        db
          .delete(rolePermissions)
          .where(
            and(eq(rolePermissions.roleId, memberRole), eq(rolePermissions.permission, permission)),
          );
      const definition = {
        periodPreset: 'custom',
        fromDate: entry.date,
        toDate: entry.date,
        userIds: [],
        clientId: null,
        projectIds: [],
        task: null,
        noteContains: '',
        fields: ['duration', 'cost'],
        groupBy: ['project'],
        totalsOnly: true,
      };
      const res = await request<EntryResponse>('/api/entries', {
        headers: member,
        method: 'POST',
        payload: entry,
      });
      expect(res.status).toBe(201);
      const verify = async (allowed: boolean) => {
        const status = allowed ? 200 : 403;
        const http = await request('/api/reports/time-report/generate', {
          headers: member,
          method: 'POST',
          payload: definition,
        });
        expect(http.status).toBe(status);
        const csv = await fetch(origin + '/api/reports/time-report/export.csv', {
          method: 'POST',
          headers: {
            ...member,
            origin: authConfiguration().origin,
            'content-type': 'application/json',
          },
          body: JSON.stringify({ definition, language: 'en' }),
        });
        expect(csv.status).toBe(status);
        const report = await callTool(reader, 'praetor_time_report', { definition });
        const exported = await callTool(reader, 'praetor_time_report', {
          definition,
          format: 'csv',
          language: 'en',
        });
        for (const result of [report, exported])
          expect(result.body.result.structuredContent.status).toBe(status);
        const entries = await callTool<EntryListResponse>(reader, 'praetor_list_time_entries', {});
        const row = entries.body.result.structuredContent.entries[0];
        expect(row.id).toBe(res.body.id);
        if (allowed) {
          expect(http.body).toMatchObject({ totals: { duration: entry.duration, cost: 125 } });
          expect(report.body.result.structuredContent.body).toEqual(http.body);
          expect(await csv.text()).toContain('125.00');
          expect(exported.body.result.structuredContent.body).toContain('125.00');
          expect(row).toMatchObject({ hourlyCost: 50, cost: 125 });
        } else {
          expect(await csv.text()).not.toContain('125.00');
          expect(row).not.toHaveProperty('cost');
          expect(row).not.toHaveProperty('hourlyCost');
          expect(JSON.stringify([report.body, exported.body])).not.toContain('125.00');
        }
      };
      try {
        await grant('reports.cost.view');
        await verify(false);
        await grant(permission);
        await verify(true);
        await revoke(permission);
        await verify(false);
      } finally {
        await revoke(permission);
        await revoke('reports.cost.view');
        await db.delete(timeEntries).where(eq(timeEntries.id, res.body.id));
      }
    }, 15000);

    test('MCP supplier quote files round-trip through browser REST with the same actor, permissions and audit', async () => {
      // A legacy varchar(100) code can include a slash and supplementary Unicode characters.
      const quoteId = `${prefix}/${'𠮷'.repeat(100 - prefix.length - 1)}`;
      const supplierId = `${prefix}-supplier`;
      await db.transaction(async (tx) => {
        await tx.insert(suppliers).values({ id: supplierId, name: supplierId });
        await tx.insert(supplierQuotes).values({
          id: quoteId,
          supplierId,
          supplierName: supplierId,
          expirationDate: '2099-12-31',
          communicationChannelId: 'qcc_email',
        });
      });
      const path = '/api/sales/supplier-quotes/' + encodeURIComponent(quoteId) + '/attachments';
      const bytes = Buffer.alloc(10 * 1024 * 1024, 123);
      const args = {
        quoteId,
        fileName: 'fixture.pdf',
        mimeType: 'application/pdf',
        data: bytes.toString('base64'),
      };
      const smallFile = { ...args, data: 'YWJj' };
      try {
        const tooLong = await callTool(writer, 'praetor_upload_supplier_quote_attachment', {
          ...smallFile,
          quoteId: quoteId + '𠮷',
        });
        expect(tooLong.body.result.isError).toBe(true);
        expect(tooLong.body.result.content[0].text).toContain('100');
        expect(tooLong.body.result.structuredContent).toBeUndefined();
        expect(
          (await callTool(reader, 'praetor_upload_supplier_quote_attachment', smallFile)).body
            .result.isError,
        ).toBe(true);
        expect(
          (await callTool(denied, 'praetor_upload_supplier_quote_attachment', smallFile)).body
            .result.structuredContent.status,
        ).toBe(403);
        const uploaded = await callTool(writer, 'praetor_upload_supplier_quote_attachment', args);
        expect(uploaded.body.result.structuredContent).toMatchObject({
          status: 201,
          body: {
            quoteId,
            uploadedByUserId: ownerId,
            fileName: args.fileName,
            fileSize: bytes.length,
          },
        });
        const { id } = uploaded.body.result.structuredContent.body as { id: string };
        const listed = await callTool(reader, 'praetor_retrieve', {
          path: '/api/sales/supplier-quotes/{id}/attachments',
          documentId: quoteId,
        });
        expect(listed.body.result.structuredContent.body).toEqual(
          (await request(path, { headers: member })).body,
        );
        const downloadArgs = { quoteId, attachmentId: id };
        const file = await callTool(
          reader,
          'praetor_download_supplier_quote_attachment',
          downloadArgs,
        );
        const browser = await fetch(origin + path + '/' + id + '/download', { headers: member });
        expect(browser.status).toBe(200);
        expect(Buffer.from(await browser.arrayBuffer()).equals(bytes)).toBe(true);
        expect(file.body.result.content[0].resource?.blob === args.data).toBe(true);
        expect(file.body.result.content[0].resource?.mimeType).toBe(args.mimeType);
        const wrongParent = await callTool(reader, 'praetor_download_supplier_quote_attachment', {
          ...downloadArgs,
          quoteId: prefix,
        });
        expect(wrongParent.body.result.structuredContent.status).toBe(404);
        expect(
          (await callTool(denied, 'praetor_download_supplier_quote_attachment', downloadArgs)).body
            .result.structuredContent.status,
        ).toBe(403);
        const audit = await db
          .select()
          .from(auditLogs)
          .where(
            and(
              eq(auditLogs.userId, ownerId),
              eq(auditLogs.action, 'supplier_quote_attachment.uploaded'),
            ),
          );
        expect(audit).toContainEqual(
          expect.objectContaining({ entityId: quoteId, ipAddress: '127.0.0.1' }),
        );
        const removed = await callTool(writer, 'praetor_mutate', {
          method: 'DELETE',
          path: `/api/sales/supplier-quotes/{id}/attachments/${id}`,
          documentId: quoteId,
        });
        expect(removed.body.result.structuredContent.status).toBe(204);
        const bad = await callTool(writer, 'praetor_upload_supplier_quote_attachment', {
          ...smallFile,
          fileName: 'invalid.txt',
        });
        expect(bad.body.result.structuredContent.status).toBe(415);
      } finally {
        const listed = await request<Array<{ id: string }>>(path, { headers: member });
        for (const attachment of listed.body)
          await request(path + '/' + attachment.id, { headers: member, method: 'DELETE' });
        await db.delete(supplierQuotes).where(eq(supplierQuotes.id, quoteId));
        await db.delete(suppliers).where(eq(suppliers.id, supplierId));
      }
    });

    test('revoking a token in browser settings takes effect on its next MCP request', async () => {
      const issued = await request<{ rawToken: string; token: { id: string } }>(
        '/api/settings/mcp-tokens',
        {
          method: 'POST',
          headers: member,
          payload: { name: 'Disposable token', scope: 'read_only' },
        },
      );
      expect(issued.status).toBe(201);
      expect((await callTool(issued.body.rawToken, 'praetor_get_current_user')).status).toBe(200);
      const revoked = await request('/api/settings/mcp-tokens/' + issued.body.token.id, {
        method: 'DELETE',
        headers: member,
      });
      expect(revoked.status).toBe(204);
      expect((await callTool(issued.body.rawToken, 'praetor_get_current_user')).status).toBe(403);
      expect((await callTool(issued.body.rawToken, 'praetor_list_assets')).status).toBe(403);
    });

    test('a live role can disable writes, individual routes or the entire MCP transport without reissuing tokens', async () => {
      const without = async (permission: string, check: () => Promise<void>) => {
        await db
          .delete(rolePermissions)
          .where(
            and(eq(rolePermissions.roleId, memberRole), eq(rolePermissions.permission, permission)),
          );
        try {
          await check();
        } finally {
          await db.insert(rolePermissions).values({ roleId: memberRole, permission });
        }
      };
      const mutation = { method: 'PUT', path: '/api/ril-drafts/2026-06', body: { rows: {} } };
      await without('access.mcp.write', async () => {
        expect((await callTool(writer, 'praetor_list_tasks')).status).toBe(200);
        expect((await callTool(writer, 'praetor_mutate', mutation)).body.result.isError).toBe(true);
      });
      await without('timesheets.ril.save', async () => {
        expect(
          (await request(mutation.path, { headers: member, method: 'PUT', payload: mutation.body }))
            .status,
        ).toBe(403);
        expect(
          (await callTool(writer, 'praetor_mutate', mutation)).body.result.structuredContent.status,
        ).toBe(403);
      });
      await without('access.mcp.view', async () => {
        for (const token of [reader, writer])
          expect((await callTool(token, 'praetor_get_current_user')).status).toBe(403);
        expect((await request('/api/tasks', { headers: member })).status).toBe(200);
      });
      expect((await callTool(writer, 'praetor_get_current_user')).status).toBe(200);
    });

    for (const timeZone of ['Pacific/Kiritimati', 'Pacific/Honolulu']) {
      for (const action of ['stop', 'delete_future']) {
        test(`local recurrence ${action} in ${timeZone} preserves history`, async () => {
          const grants = [
            'timesheets.tracker.delete',
            'projects.tasks.update',
            'timesheets.tracker.bulk_delete',
          ];
          const today = new Intl.DateTimeFormat('sv-SE', { timeZone }).format(new Date());
          const day = (offset: number) =>
            new Date(Date.parse(today) + offset * 86400000).toISOString().slice(0, 10);
          const rows = (
            [
              [-1, true, false],
              [-1, false, false],
              [0, true, false],
              [0, false, false],
              [1, true, true],
              [1, true, false],
            ] as const
          ).map(([offset, isPlaceholder, manuallyEdited]) => ({
            ...entry,
            taskId,
            userId: ownerId,
            id: randomUUID(),
            date: day(offset),
            duration: '2.50',
            isPlaceholder,
            manuallyEdited,
          }));
          const scope = inArray(
            timeEntries.id,
            rows.map((row) => row.id),
          );
          const read = () => db.select().from(timeEntries).where(scope).orderBy(timeEntries.id);
          await db
            .insert(rolePermissions)
            .values(grants.map((permission) => ({ roleId: memberRole, permission })));
          try {
            await db
              .update(tasks)
              .set({ isRecurring: true, recurrencePattern: 'daily', recurrenceStart: day(-1) })
              .where(eq(tasks.id, taskId));
            await db.insert(timeEntries).values(rows);
            const before = await read();
            const path = '/api/entries/recurring/stop';
            const preview = await request<{ revision: string }>(
              path + '/' + taskId + '?timeZone=' + encodeURIComponent(timeZone),
              { headers: member },
            );
            expect(preview.status).toBe(200);
            const key = randomUUID();
            const confirm = (zone = timeZone) =>
              request(path, {
                method: 'POST',
                headers: { ...member, 'idempotency-key': key },
                payload: { taskId, action, timeZone: zone, revision: preview.body.revision },
              });
            expect((await confirm('Invalid/Zone')).status).toBe(400);
            expect((await confirm('UTC')).status).toBe(409);
            expect(await read()).toEqual(before);
            expect((await confirm()).status).toBe(204);
            expect((await confirm()).status).toBe(204);
            const after = await read();
            expect(after).toEqual(
              before.filter(
                (row) =>
                  row.date < today ||
                  (action === 'stop' && (!row.isPlaceholder || row.manuallyEdited)),
              ),
            );
            expect(after.reduce((sum, row) => sum + Number(row.duration), 0)).toBe(
              action === 'stop' ? 10 : 5,
            );
          } finally {
            await db.delete(timeEntries).where(scope);
            await db
              .update(tasks)
              .set({ isRecurring: false, recurrencePattern: null, recurrenceStart: null })
              .where(eq(tasks.id, taskId));
            await db
              .delete(rolePermissions)
              .where(
                and(
                  eq(rolePermissions.roleId, memberRole),
                  inArray(rolePermissions.permission, grants),
                ),
              );
          }
        });
      }
    }
    test('recurring intents protect corrected hours across refresh, cleanup and retries', async () => {
      const perms = [
        'timesheets.recurring.create',
        'timesheets.recurring.delete',
        'projects.tasks.update',
        'timesheets.tracker.bulk_delete',
      ];
      const date = '2026-10-07';
      const range = { fromDate: date, toDate: date };
      const path = '/api/entries/recurring/';
      await db
        .insert(rolePermissions)
        .values(perms.map((permission) => ({ roleId: memberRole, permission })));
      try {
        await db
          .update(tasks)
          .set({ isRecurring: true, recurrencePattern: 'daily', recurrenceStart: date })
          .where(eq(tasks.id, taskId));
        const create = (key: string, headers = member) =>
          request<{ generated: EntryResponse[] }>(path + 'generate', {
            method: 'POST',
            headers: { ...headers, 'idempotency-key': key },
            payload: range,
          });
        const key = randomUUID();
        const generated = await Promise.all([
          create(key),
          create(key, secondMemberSession),
          create(randomUUID()),
        ]);
        expect(generated.map((r) => r.status)).toEqual([200, 200, 200]);
        const generatedReplay = await callTool(writer, 'praetor_mutate', {
          method: 'POST',
          path: path + 'generate',
          body: range,
          idempotencyKey: key,
        });
        expect(generatedReplay.body.result.structuredContent).toMatchObject({
          status: 200,
          body: { generated: [], replayed: true },
        });
        const entries = generated.flatMap((r) => r.body.generated);
        expect(entries).toHaveLength(1);
        const id = entries[0].id;
        const refresh = (key: string) =>
          request(path + 'refresh', {
            method: 'POST',
            headers: { ...member, 'idempotency-key': key },
            payload: { ...range, taskId },
          });
        const matching = await request('/api/entries/recurring/refresh', {
          method: 'POST',
          headers: member,
          payload: { ...range, taskId },
        });
        expect(matching.status).toBe(200);
        expect(matching.body).toMatchObject({ generatedCount: 0, skippedExistingCount: 1 });
        const edit = await request('/api/entries/' + id, {
          method: 'PUT',
          headers: member,
          payload: { version: 1, duration: 3, notes: 'manual correction' },
        });
        expect(edit.status).toBe(200);
        const refreshKey = randomUUID();
        for (const k of [refreshKey, refreshKey, randomUUID()])
          expect((await refresh(k)).status).toBe(200);
        const read = () =>
          db
            .select()
            .from(timeEntries)
            .where(and(eq(timeEntries.taskId, taskId), eq(timeEntries.date, date)));
        await db
          .delete(userTasks)
          .where(and(eq(userTasks.userId, ownerId), eq(userTasks.taskId, taskId)));
        try {
          expect((await refresh(refreshKey)).status).toBe(403);
        } finally {
          await db.insert(userTasks).values({ userId: ownerId, taskId });
        }
        expect(await read()).toMatchObject([{ id, notes: 'manual correction' }]);
        const deleteKey = randomUUID();
        const cleanup = () =>
          request(
            '/api/entries?projectId=' +
              entry.projectId +
              '&task=Dev&taskId=' +
              taskId +
              '&placeholderOnly=true',
            { method: 'DELETE', headers: { ...member, 'idempotency-key': deleteKey } },
          );
        expect((await cleanup()).status).toBe(204);
        expect(await read()).toHaveLength(1);
        await db.delete(timeEntries).where(eq(timeEntries.id, id));
        await create(key);
        expect(await read()).toHaveLength(0);
        await create(randomUUID());
        expect((await cleanup()).status).toBe(204);
        const [fresh] = await read();
        expect(fresh.manuallyEdited).toBe(false);
        // Same writes as the automatic effective-cost recalculation, without changing the fixture user.
        await db
          .update(timeEntries)
          .set({ hourlyCost: '17.50', version: fresh.version + 1 })
          .where(eq(timeEntries.id, fresh.id));
        expect(
          (
            await request(
              '/api/entries?projectId=' +
                entry.projectId +
                '&task=Dev&taskId=' +
                taskId +
                '&placeholderOnly=true',
              { method: 'DELETE', headers: member },
            )
          ).status,
        ).toBe(204);
        expect(await read()).toHaveLength(0);

        const preview = async () => {
          const response = await request<{ revision: string }>(path + 'stop/' + taskId, {
            headers: member,
          });
          expect(response.status).toBe(200);
          return response.body.revision;
        };
        const stop = (revision: string, key: string, headers = member) =>
          request(path + 'stop', {
            method: 'POST',
            headers: { ...headers, 'idempotency-key': key },
            payload: { taskId, revision, action: 'stop' },
          });
        const stale = await preview();
        await create(randomUUID());
        expect((await stop(stale, randomUUID())).status).toBe(409);
        expect(await read()).toHaveLength(1);
        const [selected] = await read();
        expect(
          (
            await request(path + 'stop/' + taskId + '?entryId=' + selected.id + '&version=2', {
              headers: member,
            })
          ).status,
        ).toBe(409);
        expect(
          (
            await request(path + 'stop/' + taskId + '?entryId=' + selected.id + '&version=1', {
              headers: member,
            })
          ).status,
        ).toBe(200);
        // Exercise removal of an upcoming placeholder even when the generation fixture is in the past.
        await db
          .update(timeEntries)
          .set({ date: '2099-01-02' })
          .where(eq(timeEntries.id, selected.id));
        const revision = await preview();
        const stopKey = randomUUID();
        const pair = await Promise.all([
          stop(revision, stopKey),
          stop(revision, stopKey, secondMemberSession),
        ]);
        expect(pair.map((r) => r.status)).toEqual([204, 204]);
        expect(
          await db.select().from(timeEntries).where(eq(timeEntries.id, selected.id)),
        ).toHaveLength(0);
        expect((await stop(revision, randomUUID())).status).toBe(409);
        await db.update(tasks).set({ isRecurring: true }).where(eq(tasks.id, taskId));
        await create(randomUUID());
        expect((await stop(revision, stopKey)).status).toBe(204);

        const [restored] = await read();
        const remove = (revision: string, action: string) =>
          request(path + 'stop', {
            method: 'POST',
            headers: { ...member, 'idempotency-key': randomUUID() },
            payload: { taskId, action, revision },
          });
        expect((await remove(await preview(), 'delete_all')).status).toBe(403);
        const permission = 'timesheets.tracker.delete';
        await db.insert(rolePermissions).values({ roleId: memberRole, permission });
        const futureId = randomUUID();
        try {
          await db
            .update(timeEntries)
            .set({ date: '2001-01-01', manuallyEdited: true })
            .where(eq(timeEntries.id, restored.id));
          await db
            .insert(timeEntries)
            .values({ ...restored, id: futureId, date: '2099-01-01', manuallyEdited: true });
          const retained = () =>
            db
              .select({ id: timeEntries.id })
              .from(timeEntries)
              .where(inArray(timeEntries.id, [restored.id, futureId]));
          expect((await remove(await preview(), 'delete_future')).status).toBe(204);
          expect(await retained()).toEqual([{ id: restored.id }]);
          await db.update(tasks).set({ isRecurring: true }).where(eq(tasks.id, taskId));
          const next = await preview();
          const outcomes = await Promise.all([
            remove(next, 'delete_all'),
            remove(next, 'delete_all'),
          ]);
          expect(outcomes.map((r) => r.status).sort()).toEqual([204, 409]);
          expect(await retained()).toEqual([]);
        } finally {
          await db.delete(timeEntries).where(inArray(timeEntries.id, [restored.id, futureId]));
          await db
            .delete(rolePermissions)
            .where(
              and(
                eq(rolePermissions.roleId, memberRole),
                eq(rolePermissions.permission, permission),
              ),
            );
        }
      } finally {
        await db
          .delete(timeEntries)
          .where(and(eq(timeEntries.taskId, taskId), eq(timeEntries.date, date)));
        await db
          .update(tasks)
          .set({ isRecurring: false, recurrencePattern: null, recurrenceStart: null })
          .where(eq(tasks.id, taskId));
        await db
          .delete(rolePermissions)
          .where(
            and(eq(rolePermissions.roleId, memberRole), inArray(rolePermissions.permission, perms)),
          );
      }
    });
    test('partial recurrence dates use the stored bound and reject the whole invalid edit', async () => {
      const id = `${prefix}-range`;
      const recurrenceStart = '2026-12-10';
      const recurrenceEnd = '2026-12-20';
      const name = 'Scheduled review';
      const path = `/api/tasks/${id}`;
      const permission = 'projects.tasks.update';
      const edit = (payload: object) => request(path, { method: 'PUT', headers: member, payload });
      await db.insert(tasks).values({
        id,
        projectId,
        name,
        isRecurring: true,
        recurrencePattern: 'daily',
        recurrenceStart,
        recurrenceEnd,
      });
      try {
        const mutation = { method: 'PUT', path, body: { recurrenceEnd: '2026-12-09' } };
        const mutate = async () =>
          (await callTool(writer, 'praetor_mutate', mutation)).body.result.structuredContent;
        await db.insert(userTasks).values({ userId: ownerId, taskId: id });
        expect((await mutate()).status).toBe(403);
        await db.insert(rolePermissions).values({ roleId: memberRole, permission });
        const error = 'recurrenceStart must be on or before recurrenceEnd';
        expect(await mutate()).toMatchObject({ status: 400, body: { error } });
        for (const patch of [{ recurrenceEnd: '2026-12-09' }, { recurrenceStart: '2026-12-21' }]) {
          const result = await edit({ ...patch, name: 'Rejected' });
          expect(result.status, JSON.stringify(result.body)).toBe(400);
          expect(result.body).toMatchObject({ error });
        }
        const read = async () => (await db.select().from(tasks).where(eq(tasks.id, id)))[0];
        expect(await read()).toMatchObject({ name, recurrenceStart, recurrenceEnd });
        expect((await edit({ recurrenceEnd: '', recurrenceStart: ' 2026-12-21 ' })).status).toBe(
          400,
        );
        const results = await Promise.all([
          edit({ recurrenceStart: '2026-12-18' }),
          edit({ recurrenceEnd: '2026-12-12' }),
        ]);
        expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
        const current = await read();
        expect(current).toMatchObject(
          results[0].status === 200
            ? { recurrenceStart: '2026-12-18', recurrenceEnd }
            : { recurrenceStart, recurrenceEnd: '2026-12-12' },
        );
        expect((await edit({ recurrenceEnd: current.recurrenceStart })).status).toBe(200);
        expect((await edit({ recurrenceStart: '2026-12-25', recurrenceEnd: null })).status).toBe(
          200,
        );
        expect((await edit({ recurrenceStart: '2026-12-26' })).status).toBe(200);
        expect(await read()).toMatchObject({ recurrenceStart: '2026-12-26', recurrenceEnd: null });
      } finally {
        await db
          .delete(rolePermissions)
          .where(
            and(eq(rolePermissions.roleId, memberRole), eq(rolePermissions.permission, permission)),
          );
        await db.delete(tasks).where(eq(tasks.id, id));
      }
    });

    test('a project editor cannot set or clear revenue without both financial grants via HTTP or MCP', async () => {
      const path = '/api/projects/' + projectId;
      const grants = ['projects.manage.update', 'projects.economics.edit'];
      await db
        .insert(rolePermissions)
        .values(grants.map((permission) => ({ roleId: memberRole, permission })));
      try {
        for (const body of [{ revenue: 0 }, { revenue: null }]) {
          expect(
            (await request(path, { headers: member, method: 'PUT', payload: body })).status,
          ).toBe(403);
          expect(
            (await callTool(writer, 'praetor_mutate', { method: 'PUT', path, body })).body.result
              .structuredContent.status,
          ).toBe(403);
        }
      } finally {
        await db
          .delete(rolePermissions)
          .where(
            and(
              eq(rolePermissions.roleId, memberRole),
              inArray(rolePermissions.permission, grants),
            ),
          );
      }
    });

    test('project detail identifies partial task scope without exposing hidden revenue', async () => {
      const path = '/api/projects/' + projectId;
      const hiddenId = prefix + '-hidden-task';
      const legacyId = prefix + '-legacy-entry';
      const grant = 'projects.economics.view';
      const detail = async () =>
        (await request<Record<string, unknown>>(path, { headers: member })).body;
      expect(await detail()).not.toHaveProperty('hasHiddenTasks');
      await db.insert(rolePermissions).values({ roleId: memberRole, permission: grant });
      try {
        await db.insert(tasks).values({ id: hiddenId, projectId, name: 'Hidden', revenue: '480' });
        expect(await detail()).toHaveProperty('hasHiddenTasks', true);
        const row = { ...entry, userId: ownerId, task: 'Hidden', duration: '2', hourlyCost: '40' };
        await db.insert(timeEntries).values([
          { ...row, id: hiddenId, taskId: hiddenId },
          { ...row, id: legacyId, taskId: null },
        ]);
        const dashboard = async () =>
          (
            await request<EntryListResponse>(
              '/api/entries?purpose=project&projectId=' + projectId,
              { headers: member },
            )
          ).body.entries.map((row) => row.id);
        expect(await dashboard()).not.toContain(hiddenId);
        const proxy = await callTool(reader, 'praetor_retrieve', { path });
        expect(proxy.body.result.structuredContent.body).toHaveProperty('hasHiddenTasks', true);
        const listed = await callTool<{ tasks: { id: string }[] }>(reader, 'praetor_list_tasks');
        expect(listed.body.result.structuredContent.tasks.map((row) => row.id)).not.toContain(
          hiddenId,
        );
        await db.insert(userTasks).values({ userId: ownerId, taskId: hiddenId });
        expect(await detail()).toHaveProperty('hasHiddenTasks', false);
        const visible = await dashboard();
        expect(visible).toContain(hiddenId);
        expect(visible).not.toContain(legacyId);
        const tracker = await request<EntryListResponse>('/api/entries?projectId=' + projectId, {
          headers: member,
        });
        expect(tracker.body.entries.map((item) => item.id)).toEqual(
          expect.arrayContaining([legacyId, hiddenId]),
        );
        expect(await detail()).toHaveProperty('revenue', 15001.23);
      } finally {
        await db.delete(timeEntries).where(inArray(timeEntries.id, [hiddenId, legacyId]));
        await db.delete(tasks).where(eq(tasks.id, hiddenId));
        await db
          .delete(rolePermissions)
          .where(
            and(eq(rolePermissions.roleId, memberRole), eq(rolePermissions.permission, grant)),
          );
      }
    });

    test('project economics follow live role changes on HTTP, direct tools and the MCP gateway without expanding project scope', async () => {
      const grant = 'projects.economics.view';
      const projectPath = '/api/projects/' + projectId;
      const hiddenPath = '/api/projects/' + prefix + '-linked-one';
      const verify = async (visible: boolean) => {
        const project = await request<Record<string, unknown>>(projectPath, { headers: member });
        expect(project.status).toBe(200);
        expect((await request(hiddenPath, { headers: member })).status).toBe(403);
        const http = await request<Record<string, unknown>[]>('/api/tasks', { headers: member });
        const tasks = await callTool<{ tasks: Record<string, unknown>[] }>(
          reader,
          'praetor_list_tasks',
        );
        const projects = await callTool<{ projects: Record<string, unknown>[] }>(
          writer,
          'praetor_list_projects',
        );
        const proxy = await callTool(reader, 'praetor_retrieve', { path: projectPath });
        const projectOutputs = [
          project.body,
          projects.body.result.structuredContent.projects.find((row) => row.id === projectId),
          proxy.body.result.structuredContent.body,
        ];
        for (const row of projectOutputs) {
          expect(row).toMatchObject({ id: projectId });
          if (visible) expect(row).toHaveProperty('revenue', 15001.23);
          else expect(row).not.toHaveProperty('revenue');
        }
        for (const row of [http.body[0], tasks.body.result.structuredContent.tasks[0]]) {
          expect(row).toMatchObject({ id: taskId });
          if (visible) expect(row).toMatchObject({ revenue: 195.5, totalRevenue: 195.5 });
          else {
            expect(row).not.toHaveProperty('revenue');
            expect(row).not.toHaveProperty('totalRevenue');
          }
        }
      };
      await verify(false);
      await db.insert(rolePermissions).values({ roleId: memberRole, permission: grant });
      try {
        await verify(true);
      } finally {
        await db
          .delete(rolePermissions)
          .where(
            and(eq(rolePermissions.roleId, memberRole), eq(rolePermissions.permission, grant)),
          );
      }
      await verify(false);
    });

    test('MCP logo upload follows live role changes and REST file validation', async () => {
      const name = 'praetor_upload_branding_logo';
      const args = {
        fileName: 'logo.png',
        mimeType: 'image/png',
        data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==',
      };
      const permission = 'administration.general.update';
      expect((await callTool(writer, name, args)).body.result.structuredContent.status).toBe(403);
      await db.insert(rolePermissions).values({ roleId: memberRole, permission });
      try {
        expect((await callTool(reader, name, args)).body.result.isError).toBe(true);
        expect(
          (await callTool(writer, name, { ...args, data: 'invalid base64' })).body.result.isError,
        ).toBe(true);
        const mismatch = await callTool(writer, name, { ...args, fileName: 'logo.txt' });
        expect(mismatch.body.result.structuredContent.status).toBe(400);
        const updated = await callTool(writer, name, args);
        expect(updated.body.result.structuredContent).toMatchObject({
          status: 200,
          body: { hasLogo: true },
        });
        const browser = await fetch(origin + '/api/branding/logo');
        expect(browser.status).toBe(200);
        expect(Buffer.from(await browser.arrayBuffer()).toString('base64')).toBe(args.data);
        expect(
          (await request('/api/branding/logo', { method: 'DELETE', headers: member })).status,
        ).toBe(200);
      } finally {
        await db
          .delete(rolePermissions)
          .where(
            and(eq(rolePermissions.roleId, memberRole), eq(rolePermissions.permission, permission)),
          );
      }
      expect((await callTool(writer, name, args)).body.result.structuredContent.status).toBe(403);
      expect((await fetch(origin + '/api/branding/logo')).status).toBe(404);
    });

    test('client codes serialize case variants and preserve unchanged legacy duplicates across HTTP and MCP', async () => {
      const grants = [
        'crm.clients.view',
        'crm.clients.create',
        'crm.clients.import',
        'crm.clients.update',
      ];
      const code = prefix + '-crm';
      const codes = [code, code.toUpperCase()];
      const mixed = prefix + '-Crm';
      const create = (clientCode: string, index: number) =>
        request<{ id: string; clientCode: string }>('/api/clients', {
          method: 'POST',
          headers: member,
          payload: { clientCode, name: 'New', fiscalCode: code + index },
        });
      await db
        .insert(rolePermissions)
        .values(grants.map((permission) => ({ roleId: memberRole, permission })));
      try {
        const results = await Promise.all(codes.map(create));
        expect(results.map((r) => r.status).sort()).toEqual([201, 400]);
        const winnerIndex = results.findIndex((r) => r.status === 201);
        const winner = results[winnerIndex].body;
        expect(winner.clientCode).toBe(codes[winnerIndex]);
        const other = codes[1 - winnerIndex];
        const imported = await callTool(writer, 'praetor_import_crm', {
          resource: 'clients',
          rows: [{ name: 'Import', clientCode: other, fiscalCode: code + '3' }],
        });
        expect(imported.body.result.structuredContent).toMatchObject({
          status: 200,
          body: {
            results: [{ success: false, errors: [{ field: 'clientCode', code: 'duplicate' }] }],
          },
        });
        await db.insert(clients).values({ id: code, name: 'Legacy', clientCode: other });
        const update = (payload: object) =>
          request('/api/clients/' + winner.id, { method: 'PUT', headers: member, payload });
        expect(
          await update({ clientCode: winner.clientCode, name: 'x'.repeat(255) }),
        ).toMatchObject({
          status: 200,
          body: { clientCode: winner.clientCode, name: 'x'.repeat(255) },
        });
        expect(await update({ clientCode: mixed })).toMatchObject({
          status: 400,
          body: { error: 'Client ID already exists' },
        });
        expect((await update({ name: 'x'.repeat(256) })).status).toBe(400);
      } finally {
        await db.delete(clients).where(inArray(clients.clientCode, [...codes, mixed]));
        await db
          .delete(rolePermissions)
          .where(
            and(
              eq(rolePermissions.roleId, memberRole),
              inArray(rolePermissions.permission, grants),
            ),
          );
      }
    });

    test('client classifications preserve IDs, client scope and permissions across HTTP and MCP', async () => {
      const path = '/api/clients/classifications';
      const grants = [
        'crm.clients.view',
        'crm.clients.create',
        'crm.clients.update',
        'crm.clients.import',
        'crm.clients.classify',
        'crm.clients.add_classification',
        'crm.clients.rename_classification',
        'crm.clients.remove_classification',
      ];
      const send = (method: 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) =>
        request<{ id: string; name: string }>(url, { method, headers: member, payload });
      const mcpList = async (classificationId?: string) =>
        (
          await callTool<{ clients: Array<{ id: string; classificationId?: string }> }>(
            reader,
            'praetor_list_clients',
            { classificationId },
          )
        ).body.result;
      const current = '/api/clients/' + clientId;
      const optionName = prefix + '-é';
      const clientCode = prefix + '-crm';
      const row = { name: 'New', clientCode, fiscalCode: clientCode };
      let optionId: string | undefined;
      try {
        expect((await request(path, { headers: member })).status).toBe(403);
        expect(
          (await request('/api/clients?classificationId=lead', { headers: member })).status,
        ).toBe(403);
        expect(
          (await mcpList()).structuredContent.clients.find((c) => c.id === clientId),
        ).not.toHaveProperty('classificationId');
        expect((await mcpList('lead')).isError).toBe(true);
        await db.insert(rolePermissions).values({ roleId: memberRole, permission: grants[0] });
        const options = await request(path, { headers: member });
        expect(options.body).toContainEqual({ id: 'lead', name: 'Lead', isDefault: true });
        expect(
          (await callTool(reader, 'praetor_retrieve', { path })).body.result.structuredContent.body,
        ).toEqual(options.body);
        expect((await send('POST', path, { name: optionName })).status).toBe(403);
        expect((await send('PUT', current, { classificationId: 'partner' })).status).toBe(403);
        await db
          .insert(rolePermissions)
          .values(grants.slice(1, 4).map((permission) => ({ roleId: memberRole, permission })));
        for (const [method, url, payload] of [
          ['POST', path, { name: optionName }],
          ['PUT', path + '/lead', { name: optionName }],
          ['DELETE', path + '/lead', undefined],
          ['POST', '/api/clients', { ...row, classificationId: 'partner' }],
          ['POST', '/api/clients/bulk', { clients: [{ ...row, classificationId: 'partner' }] }],
          ['PUT', current, { classificationId: 'partner' }],
        ] as const) {
          expect((await send(method, url, payload)).status, url).toBe(403);
          expect(
            (await callTool(writer, 'praetor_mutate', { method, path: url, body: payload })).body
              .result.structuredContent.status,
            url,
          ).toBe(403);
        }
        await db
          .insert(rolePermissions)
          .values(grants.slice(4).map((permission) => ({ roleId: memberRole, permission })));
        expect(
          (await callTool(reader, 'praetor_mutate', { method: 'DELETE', path: path + '/partner' }))
            .body.result.isError,
        ).toBe(true);
        expect(
          (await callTool(denied, 'praetor_mutate', { method: 'DELETE', path: path + '/partner' }))
            .body.result.structuredContent.status,
        ).toBe(403);
        expect(await send('DELETE', path + '/lead')).toMatchObject({
          status: 409,
          body: { errorCode: 'default' },
        });
        for (const name of ['   ', 'x'.repeat(121), 'a\nb', 'a\0b', 42, [optionName]])
          expect((await send('POST', path, { name })).status).toBe(400);
        const created = await send('POST', path, { name: ' ' + optionName + ' ' });
        expect(created).toMatchObject({
          status: 201,
          body: { name: optionName, isDefault: false },
        });
        optionId = created.body.id;
        expect((await send('POST', path, { name: optionName.toUpperCase() })).status).toBe(409);
        expect((await send('POST', path, { name: optionName.normalize('NFD') })).status).toBe(409);
        expect(
          (await send('POST', '/api/clients', { ...row, classificationId: 'missing' })).status,
        ).toBe(400);
        expect(
          await send('POST', '/api/clients', { ...row, classificationId: optionId }),
        ).toMatchObject({
          status: 201,
          body: { classificationId: optionId, classification: optionName },
        });
        const clientPath =
          '/api/clients/' + (await mcpList(optionId)).structuredContent.clients[0].id;
        for (const classificationId of [null, '', ['partner'], ['partner', 'lead']]) {
          expect((await send('PUT', clientPath, { classificationId })).status).toBe(400);
        }
        expect((await send('PUT', clientPath, { classificationId: 'missing' })).status).toBe(400);
        expect(await send('PUT', clientPath, { isDisabled: true })).toMatchObject({
          status: 200,
          body: { classificationId: optionId },
        });
        const renamed = await callTool(writer, 'praetor_mutate', {
          method: 'PUT',
          path: path + '/' + optionId,
          body: { name: prefix },
        });
        expect(renamed.body.result.structuredContent).toMatchObject({
          status: 200,
          body: { id: optionId, name: prefix },
        });
        const filtered = await request<Array<{ id: string; classificationId?: string }>>(
          '/api/clients?classificationId=' + optionId,
          {
            headers: member,
          },
        );
        expect(filtered.body).toEqual([
          expect.objectContaining({
            classificationId: optionId,
            classification: prefix,
            isDisabled: true,
          }),
        ]);
        expect((await mcpList(optionId)).structuredContent.clients).toEqual(filtered.body);
        expect(await send('DELETE', path + '/' + optionId)).toMatchObject({
          status: 409,
          body: { errorCode: 'in_use' },
        });
        expect(await send('PUT', clientPath, { classificationId: 'partner' })).toMatchObject({
          status: 200,
          body: { classification: 'Partner' },
        });
        expect((await send('DELETE', path + '/' + optionId)).status).toBe(200);
        expect((await send('DELETE', path + '/' + optionId)).status).toBe(404);
        const bulk = await send('POST', '/api/clients/bulk', {
          clients: [
            { ...row, clientCode: clientCode + '2', fiscalCode: clientCode + '2' },
            {
              ...row,
              clientCode: clientCode + '3',
              fiscalCode: clientCode + '3',
              classificationId: optionId,
            },
          ],
        });
        expect(bulk.body).toMatchObject({
          results: [
            { success: true, client: { classificationId: 'lead', classification: 'Lead' } },
            { success: false, errors: [{ field: 'classificationId', code: 'unknown_option' }] },
          ],
        });
        const audit = await db
          .select({ action: auditLogs.action })
          .from(auditLogs)
          .where(eq(auditLogs.entityId, optionId));
        expect(audit.map((event) => event.action)).toEqual(
          expect.arrayContaining([
            'client.classification.created',
            'client.classification.updated',
            'client.classification.deleted',
          ]),
        );
      } finally {
        await db
          .delete(clients)
          .where(inArray(clients.clientCode, [clientCode, clientCode + '2', clientCode + '3']));
        if (optionId)
          await db.delete(clientClassifications).where(eq(clientClassifications.id, optionId));
        await db
          .delete(rolePermissions)
          .where(
            and(
              eq(rolePermissions.roleId, memberRole),
              inArray(rolePermissions.permission, grants),
            ),
          );
      }
    }, 15000);

    test('supplier form merges disjoint edits and rejects competing saves atomically', async () => {
      const id = prefix + '-edit';
      const permission = 'crm.suppliers_all.update';
      const path = '/api/suppliers/' + id;
      const save = (payload: object, headers = member) =>
        request(path, { method: 'PUT', headers, payload });
      try {
        await db.insert(rolePermissions).values({ roleId: memberRole, permission });
        await db.insert(suppliers).values({ id, name: prefix, paymentTerms: '30' });
        expect((await save({ paymentTerms: '60', expected: { paymentTerms: '30' } })).status).toBe(
          200,
        );
        const code = { supplierCode: prefix };
        const [legacy, guarded] = await Promise.all([
          save(code),
          save({ ...code, expected: { supplierCode: null } }, secondMemberSession),
        ]);
        expect(legacy.status).toBe(200);
        expect([200, 409]).toContain(guarded.status);
        const edit = (notes: string) => ({ notes, expected: { notes: null } });
        const results = await Promise.all([save(edit('A')), save(edit('B'), secondMemberSession)]);
        expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
        const winner = results[0].status === 200 ? 'A' : 'B';
        expect(await save(edit(winner))).toMatchObject({
          status: 409,
          body: { errorCode: 'supplier_fields_changed' },
        });
        const before = { contacts: [], contactName: null, email: null, phone: null };
        const contacts = [{ fullName: 'Ada' }];
        expect((await save({ contacts, expected: before })).status).toBe(200);
        expect((await save({ contacts: [], expected: before })).status).toBe(409);
        expect(
          (await save({ contacts: [], expected: { ...before, contacts, contactName: 'Ada' } }))
            .status,
        ).toBe(200);
        const stale = await save({
          notes: 'C',
          address: 'lost',
          expected: { notes: null, address: null },
        });
        expect(stale.status).toBe(409);
        const [row] = await db.select().from(suppliers).where(eq(suppliers.id, id));
        expect(row).toMatchObject({ ...code, notes: winner, paymentTerms: '60', address: null });
        expect((await save({ notes: '', expected: { notes: winner } })).status).toBe(200);
      } finally {
        await db.delete(suppliers).where(eq(suppliers.id, id));
        await db
          .delete(rolePermissions)
          .where(
            and(eq(rolePermissions.roleId, memberRole), eq(rolePermissions.permission, permission)),
          );
      }
    });

    test('supplier writes enforce the same identity fields via REST and MCP without partial edits', async () => {
      const grants = ['crm.suppliers.create', 'crm.suppliers_all.update', 'crm.suppliers.import'];
      const path = '/api/suppliers';
      const body = { name: prefix + '-required', vatNumber: prefix };
      const missing = { method: 'POST', path, body };
      const valid = { ...body, supplierCode: prefix + '-valid' };
      try {
        expect(
          (await callTool(denied, 'praetor_mutate', missing)).body.result.structuredContent.status,
        ).toBe(403);
        await db
          .insert(rolePermissions)
          .values(grants.map((permission) => ({ roleId: memberRole, permission })));
        expect(
          (await callTool(reader, 'praetor_mutate', { ...missing, body: valid })).body.result
            .isError,
        ).toBe(true);
        const direct = await request(path, { method: 'POST', headers: member, payload: body });
        expect(direct.status).toBe(400);
        expect(direct.body).toMatchObject({ error: expect.stringContaining('supplierCode') });
        expect(
          (await callTool(writer, 'praetor_mutate', missing)).body.result.structuredContent,
        ).toMatchObject({ status: 400, body: direct.body });
        const bulk = await callTool(writer, 'praetor_bulk_mutate', {
          requests: [
            missing,
            { method: 'POST', path: path + '/bulk', body: { suppliers: [body, valid] } },
          ],
        });
        expect(bulk.body.result.structuredContent).toMatchObject({
          summary: { requested: 2, succeeded: 1, failed: 1 },
          results: [
            { status: 400 },
            {
              status: 200,
              body: {
                summary: { total: 2, succeeded: 1, failed: 1 },
                results: [
                  { success: false, errors: [{ field: 'supplierCode', code: 'required' }] },
                  { success: true, supplier: { supplierCode: valid.supplierCode } },
                ],
              },
            },
          ],
        });
        const stored = () => db.select().from(suppliers).where(eq(suppliers.name, body.name));
        const rows = await stored();
        expect(rows).toHaveLength(1);
        expect(rows[0].supplierCode).toBe(valid.supplierCode);
        const patch = {
          method: 'PUT',
          path: path + '/' + rows[0].id,
          body: { supplierCode: '', notes: 'must not persist' },
        };
        expect(
          (await callTool(writer, 'praetor_mutate', patch)).body.result.structuredContent.status,
        ).toBe(400);
        expect(
          (await request(patch.path, { method: 'PUT', headers: member, payload: patch.body }))
            .status,
        ).toBe(400);
        expect(await stored()).toEqual(rows);
      } finally {
        await db.delete(suppliers).where(eq(suppliers.name, body.name));
        await db
          .delete(rolePermissions)
          .where(
            and(
              eq(rolePermissions.roleId, memberRole),
              inArray(rolePermissions.permission, grants),
            ),
          );
      }
    }, 15000);

    test('MCP business workflows persist through the same REST routes used by the UI', async () => {
      const permissions = [
        'crm.clients.create',
        'crm.suppliers.create',
        'projects.assignments.update',
        'accounting.clients_invoices.create',
        'accounting.clients_invoices.view',
      ];
      await db
        .insert(rolePermissions)
        .values(permissions.map((permission) => ({ roleId: memberRole, permission })));
      const mutate = async (method: string, path: string, body: object) =>
        (await callTool(writer, 'praetor_mutate', { method, path, body })).body.result
          .structuredContent;
      const invoiceId = `${prefix}-invoice`;
      const rilPath = '/api/ril-drafts/2026-06';
      const notifId = `${prefix}-notification`;
      try {
        const client = await mutate('POST', '/api/clients', {
          name: prefix,
          clientCode: prefix,
          fiscalCode: prefix,
        });
        expect(client).toMatchObject({ status: 201, body: { name: prefix } });
        const supplier = await mutate('POST', '/api/suppliers', {
          name: prefix,
          supplierCode: prefix,
          vatNumber: prefix,
          pec: 'legal@example.test',
          iban: 'IT60X0542811101000000123456',
          website: 'https://example.test',
          notes: 'Private supplier notes',
        });
        expect(supplier).toMatchObject({
          status: 201,
          body: {
            name: prefix,
            pec: 'legal@example.test',
            iban: 'IT60X0542811101000000123456',
            website: 'https://example.test',
          },
        });
        const selector = await callTool<{
          suppliers: Array<{ id: string; name: string; isDisabled: boolean }>;
        }>(reader, 'praetor_list_suppliers');
        expect(
          selector.body.result.structuredContent.suppliers.find((item) => item.name === prefix),
        ).toEqual({
          id: (supplier.body as { id: string }).id,
          name: prefix,
          isDisabled: false,
        });
        for (const path of [
          '/api/clients',
          '/api/suppliers',
          '/api/sales/supplier-quotes',
          '/api/clients-orders',
        ]) {
          const rest = await request(path, { headers: member });
          expect(rest.status).toBe(200);
          expect(
            (await callTool(reader, 'praetor_retrieve', { path })).body.result.structuredContent
              .body,
          ).toEqual(rest.body);
        }
        for (const path of [`/api/projects/${projectId}/users`, `/api/tasks/${taskId}/users`]) {
          expect(
            (await request(path, { headers: member })).body,
            'Before assignment ' + path,
          ).toEqual([ownerId]);
          expect(await mutate('POST', path, { userIds: [ownerId] })).toMatchObject({ status: 200 });
          expect(
            (await request(path, { headers: member })).body,
            'After assignment ' + path,
          ).toEqual([ownerId]);
        }
        const assignees = `/api/projects/${projectId}/users`;
        const both = [ownerId, reviewerId];
        expect(await mutate('POST', assignees, { userIds: both })).toMatchObject({ status: 200 });
        expect((await request<string[]>(assignees, { headers: member })).body.toSorted()).toEqual(
          both.toSorted(),
        );
        expect(await mutate('POST', assignees, { userIds: [ownerId] })).toMatchObject({
          status: 200,
        });
        expect((await request(assignees, { headers: member })).body).toEqual([ownerId]);
        const invoiceHeader = {
          id: invoiceId,
          clientId,
          clientName: entry.clientName,
          linkedSaleId: orderIds[0],
          issueDate: entry.date,
          dueDate: entry.date,
        };
        const line = { description: 'Fixture service', unitOfMeasure: 'hours', taxRate: 22 };
        // A high MOL may produce a valid unit price but overflow the total including VAT.
        const overflow = await request('/api/invoices', {
          method: 'POST',
          headers: member,
          payload: { ...invoiceHeader, items: [{ ...line, quantity: 1100, unitPrice: 8_000_000 }] },
        });
        expect(overflow.status).toBe(400);
        expect(overflow.body).toMatchObject({ error: expect.stringContaining('Invoice total') });

        const unitPrice = 7000 / (12 * 0.9);
        const invoice = await mutate('POST', '/api/invoices', {
          ...invoiceHeader,
          items: [{ ...line, quantity: 12, unitPrice, discount: 10 }],
        });
        expect(invoice).toMatchObject({
          status: 201,
          body: {
            id: invoiceId,
            subtotal: 7000,
            taxTotal: 1540,
            total: 8540,
            items: [{ quantity: 12, unitPrice, discount: 10, taxRate: 22 }],
          },
        });
        expect((await request('/api/invoices', { headers: member })).body).toContainEqual(
          invoice.body,
        );
        const rows = {
          '16': { entrance: '09:00', exit: '17:00', notes: 'MCP contract', transfer: '', code: '' },
        };
        expect(await mutate('PUT', rilPath, { rows })).toMatchObject({ status: 200 });
        expect((await request(rilPath, { headers: member })).body).toMatchObject({ rows });
        await db.insert(notifications).values({
          id: notifId,
          userId: ownerId,
          type: 'test',
          title: 'Fixture',
          message: 'Fixture',
        });
        expect(
          (await callTool(reader, 'praetor_delete_notification', { id: notifId })).body.result
            .isError,
        ).toBe(true);
        expect(
          (
            await callTool<{ success: boolean }>(writer, 'praetor_mark_notification_read', {
              id: notifId,
            })
          ).body.result.structuredContent,
        ).toEqual({ success: true });
        expect((await request('/api/notifications', { headers: member })).body).toMatchObject({
          notifications: expect.arrayContaining([
            expect.objectContaining({ id: notifId, isRead: true }),
          ]),
        });
        const deletion = await callTool<{ success: boolean }>(
          writer,
          'praetor_delete_notification',
          { id: notifId },
        );
        expect(deletion.body.result.structuredContent).toEqual({ success: true });
        for (const [tool, action] of [
          ['praetor_mark_notification_read', 'notification.mark_read.not_found'],
          ['praetor_delete_notification', 'notification.delete.not_found'],
        ] as const) {
          const missing = await callTool(writer, tool, { id: notifId });
          expect(missing.body.result).toMatchObject({
            isError: true,
            content: [{ type: 'text', text: 'Notification not found' }],
          });
          const audit = await db
            .select({ userId: auditLogs.userId, ip: auditLogs.ipAddress })
            .from(auditLogs)
            .where(and(eq(auditLogs.entityId, notifId), eq(auditLogs.action, action)));
          expect(audit).toEqual([{ userId: ownerId, ip: '127.0.0.1' }]);
        }
      } finally {
        await db.delete(clients).where(eq(clients.clientCode, prefix));
        await db.delete(suppliers).where(eq(suppliers.supplierCode, prefix));
        await db.delete(notifications).where(eq(notifications.id, notifId));
        await db.delete(invoices).where(eq(invoices.id, invoiceId));
        await request(rilPath, { method: 'DELETE', headers: member });
        await db
          .delete(rolePermissions)
          .where(
            and(
              eq(rolePermissions.roleId, memberRole),
              inArray(rolePermissions.permission, permissions),
            ),
          );
      }
    });
  });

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

  test('inventory enforces per-action permissions and user scope for reads, changes, flags and history', async () => {
    const member = await signIn(ownerId);
    const reviewer = await signIn(reviewerId);
    const path = '/api/inventory';
    const asset = {
      code: prefix,
      type: 'pc',
      placement: 'personal',
      effectiveOn: '2026-06-01',
      userId: ownerId,
    };
    const post = (url: string, payload: object, headers = member) =>
      request<{ id: string }>(path + url, { method: 'POST', headers, payload });
    const put = (url: string, payload: object, headers = member) =>
      request(path + url, { method: 'PUT', headers, payload });
    const grants = [
      'inventory.assets.view',
      'inventory.assets.create',
      'inventory.assets.update',
      'inventory.catalog.update',
      'inventory.subscriptions.view',
      'inventory.subscriptions.create',
      'inventory.subscriptions.update',
      'inventory.assets.add_type',
      'inventory.assets.edit_type',
      'inventory.assets.remove_type',
    ];
    const grant = async (roleId: string, permissions: string[]) =>
      db.insert(rolePermissions).values(permissions.map((permission) => ({ roleId, permission })));
    const list = () =>
      request<{
        assets: { id: string; userId: string | null }[];
        people: { id: string; flagIds: string[] }[];
      }>(path + '/assets', { headers: member });
    const sub = {
      product: prefix,
      supplier: 'Test',
      type: 'term',
      billingFrequency: 'monthly',
      active: true,
      amount: 19.75,
      expiresOn: '2026-07-01',
    };
    expect((await request(path + '/assets')).status).toBe(401);
    expect((await list()).status).toBe(403);
    expect((await post('/assets', asset)).status).toBe(403);
    expect((await post('/subscriptions', sub)).status).toBe(403);
    try {
      await grant(memberRole, [grants[0]]);
      expect((await list()).body.people.map((p) => p.id)).toEqual([ownerId]);
      expect((await post('/assets', asset)).status).toBe(403);
      expect((await post('/options', { kind: 'flag', name: prefix, active: true })).status).toBe(
        403,
      );
      expect((await put('/people/' + ownerId + '/flags/example', { enabled: true })).status).toBe(
        403,
      );
      await grant(memberRole, [...grants.slice(1, 4), ...grants.slice(7)]);
      await grant(reviewerRole, grants);
      expect((await request(path + '/subscriptions', { headers: member })).status).toBe(403);
      expect((await post('/assets', { ...asset, userId: reviewerId })).status).toBe(400);
      expect((await post('/assets', { ...asset, type: 'nonexistent' })).status).toBe(400);
      expect((await post('/assets', { ...asset, placement: 'internal' })).status).toBe(400);
      expect(
        (await post('/assets', { ...asset, userId: null, placement: 'transferred' })).status,
      ).toBe(400);
      await db.update(users).set({ isDisabled: true }).where(eq(users.id, ownerId));
      try {
        expect((await post('/assets', asset, reviewer)).status).toBe(400);
      } finally {
        await db.update(users).set({ isDisabled: false }).where(eq(users.id, ownerId));
      }
      const created = await post('/assets', asset);
      expect(created.status).toBe(201);
      const url = '/assets/' + created.body.id;
      expect((await post('/assets', { ...asset, code: prefix.toUpperCase() })).status).toBe(409);
      expect((await put(url, { ...asset, userId: reviewerId, version: 1 })).status).toBe(400);
      expect((await put(url, { ...asset, userId: reviewerId, version: 1 }, reviewer)).status).toBe(
        200,
      );
      expect((await list()).body.assets.some((row) => row.id === created.body.id)).toBe(false);
      expect((await request(path + url + '/history', { headers: member })).status).toBe(404);
      // An asset outside the caller's visibility still prevents deleting its type.
      expect(
        await request(path + '/options/pc', {
          method: 'DELETE',
          headers: member,
          payload: { scope: 'personal', version: 1 },
        }),
      ).toMatchObject({ status: 409, body: { errorCode: 'typeInUse' } });
      expect((await put(url, { ...asset, version: 2 })).status).toBe(404);
      expect((await put(url, { ...asset, userId: null, version: 2 }, reviewer)).status).toBe(200);
      expect((await put(url, { ...asset, version: 2 })).status).toBe(409);
      const history = await request<object[]>(path + url + '/history', { headers: member });
      expect(history.body).toHaveLength(3);
      expect(history.body[1]).toMatchObject({ assigned: true, userName: null, actorName: null });
      expect(JSON.stringify(history.body)).not.toContain(reviewerId);
      const flag = { kind: 'flag', name: prefix, active: true };
      const {
        body: { id: flagId },
      } = await post('/options', flag);
      const toggle = '/people/' + ownerId + '/flags/' + flagId;
      expect(
        (await put('/people/' + reviewerId + '/flags/' + flagId, { enabled: true })).status,
      ).toBe(400);
      expect((await put(toggle, { enabled: true })).status).toBe(200);
      expect(
        (
          await put('/options/' + flagId, {
            ...flag,
            name: prefix + ' renamed',
            version: 1,
            active: false,
          })
        ).status,
      ).toBe(200);
      expect((await put(toggle, { enabled: false })).status).toBe(400);
      expect((await list()).body.people[0].flagIds).toContain(flagId);
      const recipient = { kind: 'recipient', name: prefix + ' original', active: true };
      const {
        body: { id: recipientId },
      } = await post('/options', recipient);
      const transfer = {
        ...asset,
        type: 'nas',
        userId: null,
        placement: 'transferred',
        recipientId,
        version: 3,
      };
      expect((await put(url, { ...transfer, recipientId: flagId })).status).toBe(400);
      expect((await put(url, { ...transfer, type: 'pc' })).status).toBe(400);
      expect((await put(url, transfer)).status).toBe(200);
      expect(
        (
          await put('/options/' + recipientId, {
            ...recipient,
            name: prefix + ' changed',
            active: false,
            version: 1,
          })
        ).status,
      ).toBe(200);
      expect((await put(url, { ...transfer, version: 4, model: 'updated' })).status).toBe(200);
      const transferred = await request<object[]>(path + url + '/history', { headers: member });
      expect(transferred.body).toHaveLength(4);
      expect(transferred.body[0]).toMatchObject({
        destination: recipient.name,
        actorName: 'Test member',
      });
      expect((await post('/subscriptions', { ...sub, type: 'perpetual' }, reviewer)).status).toBe(
        400,
      );
      expect((await post('/subscriptions', { ...sub, amount: 12.345 }, reviewer)).status).toBe(400);
      expect(
        (await post('/subscriptions', { ...sub, expiresOn: '2026-02-30' }, reviewer)).status,
      ).toBe(400);
      expect(
        (
          await post(
            '/subscriptions',
            { ...sub, type: 'ongoing', billingFrequency: 'one_time' },
            reviewer,
          )
        ).status,
      ).toBe(400);
      expect((await post('/subscriptions', { ...sub, expiresOn: null }, reviewer)).status).toBe(
        400,
      );
      const subscription = await post('/subscriptions', sub, reviewer);
      expect(subscription.status).toBe(201);
      expect(
        (await put('/subscriptions/' + subscription.body.id, { ...sub, version: 1 })).status,
      ).toBe(403);
      expect((await request(path + '/subscriptions', { headers: reviewer })).body).toContainEqual(
        expect.objectContaining(sub),
      );
    } finally {
      await db.delete(internalAssets).where(eq(internalAssets.code, prefix));
      await db.delete(internalSubscriptions).where(eq(internalSubscriptions.product, prefix));
      await db.delete(inventoryUserFlags).where(eq(inventoryUserFlags.userId, ownerId));
      await db
        .delete(inventoryOptions)
        .where(
          inArray(inventoryOptions.name, [
            prefix,
            prefix + ' renamed',
            prefix + ' original',
            prefix + ' changed',
          ]),
        );
      await db
        .delete(rolePermissions)
        .where(
          and(
            inArray(rolePermissions.roleId, [memberRole, reviewerRole]),
            inArray(rolePermissions.permission, grants),
          ),
        );
    }
  }, 15000);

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
      await tx.insert(rolePermissions).values([
        { roleId: memberRole, permission: directoryPermission },
        { roleId: reviewerRole, permission: 'timesheets.tracker.view' },
      ]);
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
              eq(rolePermissions.roleId, reviewerRole),
              eq(rolePermissions.permission, 'timesheets.tracker.view'),
            ),
          );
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
      const editable = await request<string[]>(usersUrl + '?excludeAutomatic=true', {
        headers: editor,
      });
      expect(editable.body).toEqual([ownerId]);
      const saved = await request(usersUrl, {
        method: 'POST',
        headers: editor,
        payload: { userIds: editable.body },
      });
      expect(saved.status).toBe(200);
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
      // Creation takes a project FK lock, then needs a user FK lock. A
      // membership edit holding the user first must not block that second FK.
      const concurrentTask = prefix + '-concurrent';
      await db.transaction(async (creator) => {
        await creator
          .insert(tasks)
          .values({ id: concurrentTask, projectId: parentProjectId, name: 'Concurrent creation' });
        await creator.execute(sql`SET LOCAL lock_timeout='1s'`);
        await db.transaction(async (editorTx) => {
          await lockAssignmentUsers([ownerId], editorTx);
          await creator.insert(userTasks).values({ userId: ownerId, taskId: concurrentTask });
        });
      });
      const replace = (
        path: string,
        userIds: string[],
        expectedUserIds: string[],
        key: string = randomUUID(),
      ) =>
        request(path, {
          method: 'POST',
          headers: { ...editor, 'Idempotency-Key': key },
          payload: { userIds, expectedUserIds },
        });
      const projectUrl = '/api/projects/' + parentProjectId + '/users';
      const key = randomUUID();
      expect(
        (
          await request(projectUrl, {
            method: 'POST',
            headers: { ...editor, 'Idempotency-Key': key },
            payload: { userIds: [ownerId] },
          })
        ).status,
      ).toBe(400);
      const pair = await Promise.all([
        replace(projectUrl, [ownerId], [], key),
        replace(projectUrl, [ownerId], [], key),
      ]);
      expect(pair.map((r) => r.status)).toEqual([200, 200]);
      expect((await replace(projectUrl, [], [])).status).toBe(409);
      expect((await replace(projectUrl, [], [ownerId])).status).toBe(200);
      expect((await replace(projectUrl, [ownerId], [], key)).status).toBe(200);
      expect((await request(projectUrl, { headers: editor })).body).toEqual([]);
      expect((await replace(usersUrl, [], [ownerId])).status).toBe(200);
      const additions = randomUUID();
      const addOnce = () =>
        request(addUser(ownerId), {
          method: 'PUT',
          headers: { ...editor, 'Idempotency-Key': additions },
        });
      expect((await Promise.all([addOnce(), addOnce()])).map((r) => r.status)).toEqual([204, 204]);
      const removeKey = randomUUID();
      expect((await replace(usersUrl, [], [ownerId], removeKey)).status).toBe(200);
      expect((await addOnce()).status).toBe(204);
      expect((await request(usersUrl, { headers: editor })).body).toEqual([reviewerId]);
      const competing = await Promise.all([
        replace(usersUrl, [ownerId], []),
        replace(usersUrl, [ownerId], []),
      ]);
      expect(competing.map((r) => r.status).sort()).toEqual([200, 409]);
      expect((await replace(usersUrl, [], [ownerId], removeKey)).status).toBe(200);
      expect(
        (await request(usersUrl + '?excludeAutomatic=true', { headers: editor })).body,
      ).toEqual([ownerId]);
      await db
        .delete(rolePermissions)
        .where(
          and(
            eq(rolePermissions.roleId, reviewerRole),
            eq(rolePermissions.permission, 'projects.assignments.update'),
          ),
        );
      expect((await addOnce()).status).toBe(403);
      expect((await replace(projectUrl, [ownerId], [], key)).status).toBe(403);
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
    const editPermissions = ['hr.employee_assignments.update', 'projects.tasks_all.view'];
    const url = `/api/users/${ownerId}/assignments`;
    await db.transaction(async (tx) => {
      await tx
        .insert(rolePermissions)
        .values(editPermissions.map((permission) => ({ roleId: reviewerRole, permission })));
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
              inArray(rolePermissions.permission, editPermissions),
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

  test('entry owner lock allows notification foreign keys in a second transaction', async () => {
    await db.transaction(async (tx) => {
      await tx.select({ id: users.id }).from(users).where(eq(users.id, ownerId)).for('key share');
      await db.transaction(async (writer) => {
        await writer.execute(sql`SET LOCAL lock_timeout = '500ms'`);
        expect(await lockById(ownerId, writer, 'no key update')).toBe(true);
      });
    });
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
      const newPassword = randomUUID().slice(0, 5);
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

  test('returns an invalid OIDC state to manual sign-in on the configured origin', async () => {
    const callback = await fetch(
      `${origin}/api/auth/sso/callback/${fixtureProvider.id}?state=invalid&code=invalid`,
      { redirect: 'manual' },
    );
    expect(callback.status).toBe(302);
    const location = new URL(callback.headers.get('location') ?? '', authConfiguration().origin);
    expect(location.origin).toBe(authConfiguration().origin);
    expect(location.pathname).toBe('/');
    expect(location.searchParams.get('ssoError')).toBe('1');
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

  test('creates a local account and its custom roles together, with a selectable default', async () => {
    const admin = await signIn('u1');
    const username = `${prefix}-local`;
    const email = loginEmail(username);
    const payload = {
      name: 'Local Roles',
      username,
      password,
      email,
      roleIds: [memberRole, reviewerRole],
      primaryRoleId: reviewerRole,
    };
    const post = (overrides: object) =>
      request<{ id: string }>('/api/users', {
        method: 'POST',
        headers: admin,
        payload: { ...payload, ...overrides },
      });
    expect((await post({ primaryRoleId: 'admin' })).status).toBe(400);
    expect((await post({ email: loginEmail(ownerId) })).status).toBe(400);
    expect(await db.select().from(users).where(eq(users.username, username))).toHaveLength(0);
    const created = await post({});
    expect(created.status).toBe(201);
    const { id } = created.body;
    try {
      const rolesPath = `/api/users/${id}/roles`;
      const read = () =>
        request<{ roleIds: string[]; primaryRoleId: string }>(rolesPath, { headers: admin });
      const saved = await read();
      expect(saved.body.roleIds.sort()).toEqual(payload.roleIds);
      expect(saved.body.primaryRoleId).toBe(reviewerRole);
      const session = await signIn(username);
      expect((await request('/api/auth/me', { headers: session })).body).toMatchObject({
        id,
        role: reviewerRole,
      });
      const change = (roleId: string) =>
        request('/api/auth/switch-role', { method: 'POST', headers: session, payload: { roleId } });
      expect((await change('admin')).status).toBe(403);
      expect((await change(memberRole)).status).toBe(200);
      expect((await read()).body.primaryRoleId).toBe(reviewerRole);
      const update = (primaryRoleId: string) =>
        request(rolesPath, {
          method: 'PUT',
          headers: admin,
          payload: { roleIds: payload.roleIds, primaryRoleId },
        });
      expect((await update('admin')).status).toBe(400);
      expect((await read()).body.primaryRoleId).toBe(reviewerRole);
      expect((await update(memberRole)).status).toBe(200);
      expect((await read()).body.primaryRoleId).toBe(memberRole);
    } finally {
      await db.delete(users).where(eq(users.id, id));
      await request('/api/auth/sign-out', { method: 'POST', headers: admin });
    }
  });

  test('reserves only explicit OIDC accounts and atomically pins one verified subject', async () => {
    const admin = await signIn('u1');
    const username = `${prefix}-pending`;
    const email = loginEmail(username);
    const payload = {
      name: 'Pending Account',
      username,
      email,
      roleIds: [reviewerRole, memberRole],
      primaryRoleId: memberRole,
      authProviderId: fixtureProvider.id,
    };
    for (const invalid of [
      { password },
      { authSubject: '' },
      { authSubject: pendingOidcSubject('u1') },
      { primaryRoleId: 'admin' },
      { authProviderId: privateProvidersWithoutTrust[0].id },
      { username: email.toUpperCase() },
    ]) {
      const rejected = await request('/api/users', {
        method: 'POST',
        headers: admin,
        payload: { ...payload, ...invalid },
      });
      expect(rejected.status).toBe(400);
    }
    const created = await request<{ id: string }>('/api/users', {
      method: 'POST',
      headers: admin,
      payload,
    });
    expect(created.status).toBe(201);
    const { id } = created.body;
    try {
      expect(created.body).toMatchObject({ authMethod: 'oidc', role: memberRole });
      expect(created.body).not.toHaveProperty('authSubject');
      expect(await db.select().from(authAccount).where(eq(authAccount.userId, id))).toHaveLength(0);
      const local = await request('/api/auth/sign-in/email', {
        method: 'POST',
        payload: { email, password },
      });
      expect(local.status).toBe(401);

      const { adapter } = await getAuth().$context;
      const identity = (
        claims: Record<string, unknown> = {},
        providerId = fixtureProvider.id,
        issuer = fixtureProvider.issuer,
        sub = randomUUID(),
      ) => ({
        providerId,
        accountKey: { issuer, accountId: sub },
        verifiedIdTokenClaims: {
          iss: issuer,
          sub,
          email: email.toUpperCase(),
          email_verified: true,
          preferred_username: username,
          ...claims,
        },
      });
      const bind = (...args: Parameters<typeof identity>) =>
        adapter.transaction((database) => bindPendingOidcUser(identity(...args), database));
      for (const invalid of [
        { email_verified: false },
        { email_verified: 'true' },
        { email: loginEmail(ownerId) },
        { preferred_username: 'someone-else' },
        { preferred_username: undefined },
        { iss: 'wrong' },
        { sub: 'wrong' },
      ])
        expect(await bind(invalid)).toBeNull();
      expect(await bind({}, 'other')).toBeNull();
      expect(await bind({}, fixtureProvider.id, 'https://other.example.test')).toBeNull();
      expect(await bind({ email: loginEmail(ownerId), preferred_username: ownerId })).toBeNull();
      await db.update(users).set({ isDisabled: true }).where(eq(users.id, id));
      expect(await bind()).toBeNull();
      await db.update(users).set({ isDisabled: false }).where(eq(users.id, id));
      await expect(
        adapter.transaction(async (database) => {
          expect(await bindPendingOidcUser(identity(), database)).toEqual({ id });
          throw new Error('Simulated account link failure');
        }),
      ).rejects.toThrow('Simulated account link failure');
      const [pending] = await db.select().from(users).where(eq(users.id, id));
      expect(pending.authSubject).toBe(pendingOidcSubject(id));
      const lookup = (subject: string) =>
        findSsoUser('oidc', fixtureProvider.id, fixtureProvider.issuer, subject);
      expect(await lookup(pendingOidcSubject(id))).toBeNull();
      const subjects = [randomUUID(), randomUUID()];
      const results = await Promise.all(
        subjects.map((subject) => bind({}, fixtureProvider.id, fixtureProvider.issuer, subject)),
      );
      expect(results.filter(Boolean)).toEqual([{ id }]);
      expect(await bind()).toBeNull();
      const [stored] = await db.select().from(users).where(eq(users.id, id));
      const assigned = await db.select().from(userRoles).where(eq(userRoles.userId, id));
      expect(assigned.map((row) => row.roleId).sort()).toEqual([memberRole, reviewerRole]);
      expect(stored).toMatchObject({
        authSubject: subjects[results.findIndex(Boolean)],
        authIssuer: fixtureProvider.issuer,
        authProviderId: fixtureProvider.id,
        role: memberRole,
      });
      // v0.14.0 allowed real subjects with the prefix now used for reservations.
      const legacy = 'urn:praetor:pending-oidc:customer';
      await db.update(users).set({ authSubject: legacy }).where(eq(users.id, id));
      expect(await lookup(legacy)).toEqual({ id });
      expect(await bind()).toBeNull();
    } finally {
      await db.delete(users).where(eq(users.id, id));
      await request('/api/auth/sign-out', { method: 'POST', headers: admin });
    }
  });

  test('publishes only configured provider labels and protects administration and sign-out', async () => {
    const providers = await request('/api/auth/providers');
    expect(providers.headers.get('cache-control')).toBe('no-store');
    expect(providers.body).toEqual([
      {
        id: fixtureProvider.id,
        name: fixtureProvider.name,
        protocol: 'oidc',
        bindOnFirstLogin: true,
        autoRedirect: true,
      },
      ...privateProvidersWithoutTrust.map(({ id, name, protocol }) => ({ id, name, protocol })),
    ]);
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
    expect(deniedOrigin.headers.has('access-control-allow-origin')).toBe(false);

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
