import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, mock, test } from 'bun:test';
import type { FastifyInstance, FastifyPluginAsync } from 'fastify';
import * as realMcpTokensRepo from '../../repositories/mcpTokensRepo.ts';
import * as realPersonalAccessTokensRepo from '../../repositories/personalAccessTokensRepo.ts';
import * as realRolesRepo from '../../repositories/rolesRepo.ts';
import * as realSettingsRepo from '../../repositories/settingsRepo.ts';
import * as realUsersRepo from '../../repositories/usersRepo.ts';
import * as realAudit from '../../utils/audit.ts';
import * as realPermissions from '../../utils/permissions.ts';
import {
  installAuthMiddlewareMock,
  restoreAuthMiddlewareMock,
} from '../helpers/authMiddlewareMock.ts';
import { buildRouteTestApp } from '../helpers/buildRouteTestApp.ts';
import { sessionFixture } from '../helpers/sessionFixture.ts';

// hashPersonalAccessToken (HMAC-keyed, exercised via the settings routes) requires
// ENCRYPTION_KEY at call time.
process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || 'test-encryption-key-32-bytes-long!!';

const usersRepoSnap = { ...realUsersRepo };
const rolesRepoSnap = { ...realRolesRepo };
const permissionsSnap = { ...realPermissions };
const settingsRepoSnap = { ...realSettingsRepo };
const mcpTokensRepoSnap = { ...realMcpTokensRepo };
const personalAccessTokensRepoSnap = { ...realPersonalAccessTokensRepo };
const auditSnap = { ...realAudit };

const findAuthUserByIdMock = mock();
const findCoreByIdMock = mock();
const userHasRoleMock = mock();
const findRoleByIdMock = mock();
const listRolesByIdsMock = mock();
const getRolePermissionsMock = mock();
const getOrCreateForUserMock = mock();
const guardedSaveMock = mock();
const upsertForUserMock = mock();
const listMcpTokensForUserMock = mock();
const generateRawMcpTokenMock = mock();
const createMcpTokenForUserMock = mock();
const revokeMcpTokenForUserMock = mock();
const findPersonalAccessTokenByUserIdMock = mock();
const findPersonalAccessTokenByTokenHashMock = mock();
const createPersonalAccessTokenIfMissingMock = mock();
const renewPersonalAccessTokenForUserMock = mock();
const markPersonalAccessTokenUsedMock = mock(async () => undefined);
const logAuditMock = mock(async () => undefined);

let routePlugin: FastifyPluginAsync;

beforeAll(async () => {
  installAuthMiddlewareMock();

  mock.module('../../repositories/usersRepo.ts', () => ({
    ...usersRepoSnap,
    findAuthUserById: findAuthUserByIdMock,
    findCoreById: findCoreByIdMock,
  }));
  mock.module('../../repositories/rolesRepo.ts', () => ({
    ...rolesRepoSnap,
    findById: findRoleByIdMock,
    listByIds: listRolesByIdsMock,
    userHasRole: userHasRoleMock,
  }));
  mock.module('../../utils/permissions.ts', () => ({
    ...permissionsSnap,
    getRolePermissions: getRolePermissionsMock,
  }));
  mock.module('../../repositories/settingsRepo.ts', () => ({
    ...settingsRepoSnap,
    getOrCreateForUser: getOrCreateForUserMock,
    updateRilDefaults: guardedSaveMock,
    upsertForUser: upsertForUserMock,
  }));

  mock.module('../../repositories/mcpTokensRepo.ts', () => ({
    ...mcpTokensRepoSnap,
    listForUser: listMcpTokensForUserMock,
    generateRawToken: generateRawMcpTokenMock,
    createForUser: createMcpTokenForUserMock,
    revokeForUser: revokeMcpTokenForUserMock,
  }));
  mock.module('../../repositories/personalAccessTokensRepo.ts', () => ({
    ...personalAccessTokensRepoSnap,
    findByUserId: findPersonalAccessTokenByUserIdMock,
    findByTokenHash: findPersonalAccessTokenByTokenHashMock,
    createForUserIfMissing: createPersonalAccessTokenIfMissingMock,
    renewForUser: renewPersonalAccessTokenForUserMock,
    markUsed: markPersonalAccessTokenUsedMock,
  }));
  mock.module('../../utils/audit.ts', () => ({
    ...auditSnap,
    logAudit: logAuditMock,
  }));

  routePlugin = (await import('../../routes/settings.ts')).default as FastifyPluginAsync;
});

afterAll(() => {
  restoreAuthMiddlewareMock();
  mock.module('../../repositories/usersRepo.ts', () => usersRepoSnap);
  mock.module('../../repositories/rolesRepo.ts', () => rolesRepoSnap);
  mock.module('../../utils/permissions.ts', () => permissionsSnap);
  mock.module('../../repositories/settingsRepo.ts', () => settingsRepoSnap);
  mock.module('../../repositories/mcpTokensRepo.ts', () => mcpTokensRepoSnap);
  mock.module('../../repositories/personalAccessTokensRepo.ts', () => ({
    ...personalAccessTokensRepoSnap,
  }));
  mock.module('../../utils/audit.ts', () => auditSnap);
});

const HAPPY_USER = {
  id: 'u1',
  name: 'Alice',
  username: 'alice',
  role: 'user',
  avatarInitials: 'AL',
  isDisabled: false,
  sessionVersion: 1,
  tokenVersion: 0,
};

const HAPPY_SETTINGS = {
  fullName: 'Alice',
  email: 'alice@example.com',
  language: 'en',
  rilWeekdayTransferDefaults: {},
  defaultTableRowsPerPage: null,
  density: 'standard',
};

const HAPPY_PERSONAL_ACCESS_TOKEN = {
  userId: 'u1',
  tokenHash: 'a'.repeat(64),
  tokenPrefix: 'praetor_pat_abc12345',
  createdAt: new Date('2026-05-11T08:00:00.000Z'),
  updatedAt: new Date('2026-05-11T09:00:00.000Z'),
  lastUsedAt: null,
};

const allMocks = [
  findAuthUserByIdMock,
  findCoreByIdMock,
  userHasRoleMock,
  findRoleByIdMock,
  listRolesByIdsMock,
  getRolePermissionsMock,
  getOrCreateForUserMock,
  upsertForUserMock,
  listMcpTokensForUserMock,
  generateRawMcpTokenMock,
  createMcpTokenForUserMock,
  revokeMcpTokenForUserMock,
  findPersonalAccessTokenByUserIdMock,
  findPersonalAccessTokenByTokenHashMock,
  createPersonalAccessTokenIfMissingMock,
  renewPersonalAccessTokenForUserMock,
  markPersonalAccessTokenUsedMock,
  logAuditMock,
];

let testApp: FastifyInstance;

const LOCAL_CORE_USER = {
  id: 'u1',
  name: 'Alice',
  username: 'alice',
  role: 'user',
  employeeType: 'app_user',
  authMethod: 'local',
  authProviderId: null,
};

beforeEach(async () => {
  for (const m of allMocks) m.mockReset();
  findAuthUserByIdMock.mockResolvedValue(HAPPY_USER);
  findCoreByIdMock.mockResolvedValue(LOCAL_CORE_USER);
  userHasRoleMock.mockResolvedValue(true);
  findRoleByIdMock.mockImplementation((id: string) =>
    Promise.resolve({ id, name: id === 'top_manager' ? 'Top Manager' : 'Delivery Lead' }),
  );
  listRolesByIdsMock.mockImplementation((ids: string[]) =>
    Promise.resolve(
      new Map(
        ids.map((id) => [id, { id, name: id === 'top_manager' ? 'Top Manager' : 'Delivery Lead' }]),
      ),
    ),
  );
  getRolePermissionsMock.mockResolvedValue([
    'settings.update',
    'access.mcp.view',
    'access.mcp.write',
    'access.mcp.issue',
    'access.mcp.bulk',
    'access.personal.renew',
  ]);
  listMcpTokensForUserMock.mockResolvedValue([]);
  generateRawMcpTokenMock.mockReturnValue('praetor_mcp_raw');
  createMcpTokenForUserMock.mockResolvedValue({
    id: 'mcp-token-1',
    roleId: 'user',
    name: 'Agent',
    tokenPrefix: 'praetor_mcp_raw',
    scope: 'full',
    createdAt: 1000,
    lastUsedAt: null,
  });
  revokeMcpTokenForUserMock.mockResolvedValue(true);
  findPersonalAccessTokenByUserIdMock.mockResolvedValue(HAPPY_PERSONAL_ACCESS_TOKEN);
  findPersonalAccessTokenByTokenHashMock.mockResolvedValue({
    userId: 'u1',
    tokenVersionAtIssue: HAPPY_USER.tokenVersion,
    lastUsedAt: null,
    updatedAt: new Date(),
  });
  createPersonalAccessTokenIfMissingMock.mockResolvedValue({
    record: HAPPY_PERSONAL_ACCESS_TOKEN,
    created: false,
  });
  renewPersonalAccessTokenForUserMock.mockResolvedValue(HAPPY_PERSONAL_ACCESS_TOKEN);
  logAuditMock.mockImplementation(async () => undefined);

  testApp = await buildRouteTestApp(routePlugin, '/api/settings');
});

afterEach(async () => {
  await testApp.close();
});

const authHeader = (activeRole?: string) => ({
  authorization: `Bearer ${sessionFixture({ userId: 'u1', activeRole })}`,
});
const patHeader = () => ({ authorization: 'Bearer praetor_pat_forged-test-token' });

describe('GET /api/settings', () => {
  test('200 returns settings via getOrCreateForUser with defaults', async () => {
    getOrCreateForUserMock.mockResolvedValue(HAPPY_SETTINGS);

    const res = await testApp.inject({
      method: 'GET',
      url: '/api/settings',
      headers: authHeader(),
    });

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual(HAPPY_SETTINGS);
    expect(getOrCreateForUserMock).toHaveBeenCalledWith('u1', {
      fullName: 'Alice',
      email: 'alice@example.com',
    });
  });

  test('401 missing token', async () => {
    const res = await testApp.inject({ method: 'GET', url: '/api/settings' });
    expect(res.statusCode).toBe(401);
  });
});

describe('PUT /api/settings', () => {
  test.each(['auto', 'standard', 'compact'])(
    'saves %s density only for the signed-in user',
    async (density) => {
      upsertForUserMock.mockResolvedValue({ ...HAPPY_SETTINGS, density });
      const res = await testApp.inject({
        method: 'PUT',
        url: '/api/settings',
        headers: authHeader(),
        payload: { density },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().density).toBe(density);
      expect(upsertForUserMock).toHaveBeenCalledWith('u1', expect.objectContaining({ density }));
      expect(findCoreByIdMock).not.toHaveBeenCalled();
    },
  );

  test.each([
    { density: 'tiny' },
    { density: null },
    { density: 'compact', expectedProfile: { fullName: 'Alice' }, fullName: 'New' },
    { density: 'compact', expectedRilWeekdayTransferDefaults: {}, rilWeekdayTransferDefaults: {} },
  ])('rejects invalid or mixed density patches %j', async (payload) => {
    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/settings',
      headers: authHeader(),
      payload,
    });
    expect(res.statusCode).toBe(400);
    expect(upsertForUserMock).not.toHaveBeenCalled();
  });

  test.each([5, 10, 20, 50, null])('accepts rows per page %s for an SSO user', async (size) => {
    findCoreByIdMock.mockResolvedValue({ ...LOCAL_CORE_USER, authMethod: 'oidc' });
    upsertForUserMock.mockResolvedValue({ ...HAPPY_SETTINGS, defaultTableRowsPerPage: size });

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/settings',
      headers: authHeader(),
      payload: { defaultTableRowsPerPage: size },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().defaultTableRowsPerPage).toBe(size);
    expect(findCoreByIdMock).not.toHaveBeenCalled();
    expect(upsertForUserMock).toHaveBeenCalledWith(
      'u1',
      expect.objectContaining({ defaultTableRowsPerPage: size }),
    );
  });

  test('rejects an unsupported rows-per-page setting', async () => {
    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/settings',
      headers: authHeader(),
      payload: { defaultTableRowsPerPage: 25 },
    });

    expect(res.statusCode).toBe(400);
    expect(upsertForUserMock).not.toHaveBeenCalled();
  });

  test('200 happy update', async () => {
    upsertForUserMock.mockResolvedValue({
      ...HAPPY_SETTINGS,
      fullName: 'Alice B',
      language: 'it',
    });

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/settings',
      headers: authHeader(),
      payload: { fullName: 'Alice B', email: 'alice@b.com', language: 'it' },
    });

    expect(res.statusCode).toBe(200);
    expect(upsertForUserMock).toHaveBeenCalledWith('u1', {
      fullName: 'Alice B',
      email: 'alice@b.com',
      language: 'it',
      rilWeekdayTransferDefaults: null,
    });
  });

  test('200 with no fields → upsert with all nulls', async () => {
    upsertForUserMock.mockResolvedValue(HAPPY_SETTINGS);

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/settings',
      headers: authHeader(),
      payload: {},
    });

    expect(res.statusCode).toBe(200);
    expect(upsertForUserMock).toHaveBeenCalledWith('u1', {
      fullName: null,
      email: null,
      language: null,
      rilWeekdayTransferDefaults: null,
    });
  });

  test('limits the trimmed profile name to 255 Unicode characters before writing', async () => {
    const save = (fullName: string) =>
      testApp.inject({
        method: 'PUT',
        url: '/api/settings',
        headers: authHeader(),
        payload: { fullName },
      });
    upsertForUserMock.mockResolvedValue(HAPPY_SETTINGS);
    expect((await save('Q'.repeat(256))).statusCode).toBe(400);
    expect(upsertForUserMock).not.toHaveBeenCalled();
    expect((await save(' ' + '🌿'.repeat(255) + ' ')).statusCode).toBe(200);
  });

  test('400 fullName whitespace-only', async () => {
    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/settings',
      headers: authHeader(),
      payload: { fullName: '   ' },
    });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).error).toMatch(/fullName/);
  });

  test('400 invalid email format', async () => {
    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/settings',
      headers: authHeader(),
      payload: { email: 'not-an-email' },
    });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).error).toMatch(/email/);
  });

  test('400 invalid language enum (rejected by Fastify schema)', async () => {
    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/settings',
      headers: authHeader(),
      payload: { language: 'fr' },
    });
    expect(res.statusCode).toBe(400);
  });

  test('401 missing token', async () => {
    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/settings',
      payload: { fullName: 'X' },
    });
    expect(res.statusCode).toBe(401);
  });

  test('403 non-local user cannot update fullName', async () => {
    findCoreByIdMock.mockResolvedValue({ ...LOCAL_CORE_USER, authMethod: 'oidc' });

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/settings',
      headers: authHeader(),
      payload: { fullName: 'Alice B' },
    });

    expect(res.statusCode).toBe(403);
    expect(JSON.parse(res.body).error).toMatch(/identity provider/);
    expect(upsertForUserMock).not.toHaveBeenCalled();
  });

  test('403 non-local user cannot update email', async () => {
    findCoreByIdMock.mockResolvedValue({ ...LOCAL_CORE_USER, authMethod: 'oidc' });

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/settings',
      headers: authHeader(),
      payload: { email: 'alice@new.com' },
    });

    expect(res.statusCode).toBe(403);
    expect(upsertForUserMock).not.toHaveBeenCalled();
  });

  test('200 non-local user can still change language', async () => {
    findCoreByIdMock.mockResolvedValue({ ...LOCAL_CORE_USER, authMethod: 'saml' });
    upsertForUserMock.mockResolvedValue({ ...HAPPY_SETTINGS, language: 'it' });

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/settings',
      headers: authHeader(),
      payload: { language: 'it' },
    });

    expect(res.statusCode).toBe(200);
    expect(upsertForUserMock).toHaveBeenCalledWith('u1', {
      fullName: null,
      email: null,
      language: 'it',
      rilWeekdayTransferDefaults: null,
    });
  });

  test('409 preserves concurrent settings when the original field is stale', async () => {
    guardedSaveMock.mockResolvedValueOnce(undefined);
    const response = await testApp.inject({
      method: 'PUT',
      url: '/api/settings',
      headers: authHeader(),
      payload: {
        rilWeekdayTransferDefaults: { monday: 'Remote' },
        expectedRilWeekdayTransferDefaults: { monday: 'Office' },
      },
    });
    expect(response.statusCode).toBe(409);
    expect(guardedSaveMock).toHaveBeenCalledTimes(1);
    expect(upsertForUserMock).not.toHaveBeenCalled();
  });

  test('200 sanitizes and forwards rilWeekdayTransferDefaults', async () => {
    upsertForUserMock.mockResolvedValue({
      ...HAPPY_SETTINGS,
      rilWeekdayTransferDefaults: { monday: 'Telelavoro', friday: 'In sede' },
    });

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/settings',
      headers: authHeader(),
      payload: {
        rilWeekdayTransferDefaults: { monday: 'Telelavoro', friday: ' In sede ', tuesday: '  ' },
      },
    });

    expect(res.statusCode).toBe(200);
    // tuesday is blank → dropped; friday is trimmed.
    expect(upsertForUserMock).toHaveBeenCalledWith('u1', {
      fullName: null,
      email: null,
      language: null,
      rilWeekdayTransferDefaults: { monday: 'Telelavoro', friday: 'In sede' },
    });
  });

  test('strips unknown weekday keys before persisting (Fastify removeAdditional)', async () => {
    upsertForUserMock.mockResolvedValue(HAPPY_SETTINGS);

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/settings',
      headers: authHeader(),
      payload: { rilWeekdayTransferDefaults: { monday: 'Telelavoro', saturday: 'In sede' } },
    });

    expect(res.statusCode).toBe(200);
    // `saturday` is not a configurable weekday → stripped by the schema; only `monday` survives.
    expect(upsertForUserMock).toHaveBeenCalledWith('u1', {
      fullName: null,
      email: null,
      language: null,
      rilWeekdayTransferDefaults: { monday: 'Telelavoro' },
    });
  });
});

describe('MCP token settings routes', () => {
  test('GET /api/settings/mcp-tokens returns current user tokens', async () => {
    listMcpTokensForUserMock.mockResolvedValue([
      {
        id: 'mcp-token-1',
        roleId: 'user',
        roleName: 'Delivery Lead',
        name: 'Agent',
        tokenPrefix: 'praetor_mcp_abcd',
        scope: 'full',
        createdAt: 1000,
        lastUsedAt: null,
      },
    ]);

    const res = await testApp.inject({
      method: 'GET',
      url: '/api/settings/mcp-tokens',
      headers: authHeader(),
    });

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual([
      {
        id: 'mcp-token-1',
        roleId: 'user',
        roleName: 'Delivery Lead',
        name: 'Agent',
        tokenPrefix: 'praetor_mcp_abcd',
        scope: 'full',
        createdAt: 1000,
        lastUsedAt: null,
      },
    ]);
    expect(listMcpTokensForUserMock).toHaveBeenCalledWith('u1');
    expect(listRolesByIdsMock).toHaveBeenCalledWith(['user']);
  });

  test('GET /api/settings/mcp-tokens rejects personal access token authentication', async () => {
    const res = await testApp.inject({
      method: 'GET',
      url: '/api/settings/mcp-tokens',
      headers: patHeader(),
    });

    expect(res.statusCode).toBe(403);
    expect(JSON.parse(res.body).error).toBe('Session authentication required');
    expect(listMcpTokensForUserMock).not.toHaveBeenCalled();
  });

  test('POST /api/settings/mcp-tokens creates token and returns raw token once', async () => {
    const res = await testApp.inject({
      method: 'POST',
      url: '/api/settings/mcp-tokens',
      headers: authHeader(),
      payload: { name: 'Agent' },
    });

    expect(res.statusCode).toBe(201);
    expect(JSON.parse(res.body)).toEqual({
      token: {
        id: 'mcp-token-1',
        roleId: 'user',
        roleName: 'Delivery Lead',
        name: 'Agent',
        tokenPrefix: 'praetor_mcp_raw',
        scope: 'full',
        createdAt: 1000,
        lastUsedAt: null,
      },
      rawToken: 'praetor_mcp_raw',
    });
    expect(createMcpTokenForUserMock).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u1',
        roleId: 'user',
        name: 'Agent',
        rawToken: 'praetor_mcp_raw',
        scope: 'full',
      }),
    );
  });

  test('does not persist a token when its role name cannot be resolved', async () => {
    findRoleByIdMock.mockRejectedValueOnce(new Error('role lookup unavailable'));

    const res = await testApp.inject({
      method: 'POST',
      url: '/api/settings/mcp-tokens',
      headers: authHeader(),
      payload: { name: 'Agent' },
    });

    expect(res.statusCode).toBe(500);
    expect(createMcpTokenForUserMock).not.toHaveBeenCalled();
  });

  test('POST /api/settings/mcp-tokens binds the token to the active session role', async () => {
    createMcpTokenForUserMock.mockResolvedValue({
      id: 'mcp-token-1',
      roleId: 'top_manager',
      name: 'Top Manager Agent',
      tokenPrefix: 'praetor_mcp_raw',
      scope: 'full',
      createdAt: 1000,
      lastUsedAt: null,
    });

    const res = await testApp.inject({
      method: 'POST',
      url: '/api/settings/mcp-tokens',
      headers: authHeader('top_manager'),
      payload: { name: 'Top Manager Agent' },
    });

    expect(res.statusCode).toBe(201);
    expect(createMcpTokenForUserMock).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u1',
        roleId: 'top_manager',
        name: 'Top Manager Agent',
      }),
    );
    expect(JSON.parse(res.body).token.roleId).toBe('top_manager');
    expect(JSON.parse(res.body).token.roleName).toBe('Top Manager');
  });

  test('POST /api/settings/mcp-tokens rejects personal access token authentication', async () => {
    const res = await testApp.inject({
      method: 'POST',
      url: '/api/settings/mcp-tokens',
      headers: patHeader(),
      payload: { name: 'Persistence token' },
    });

    expect(res.statusCode).toBe(403);
    expect(JSON.parse(res.body).error).toBe('Session authentication required');
    expect(listMcpTokensForUserMock).not.toHaveBeenCalled();
    expect(createMcpTokenForUserMock).not.toHaveBeenCalled();
  });

  test('POST /api/settings/mcp-tokens defaults scope to full when omitted', async () => {
    const res = await testApp.inject({
      method: 'POST',
      url: '/api/settings/mcp-tokens',
      headers: authHeader(),
      payload: { name: 'Agent' },
    });

    expect(res.statusCode).toBe(201);
    expect(createMcpTokenForUserMock).toHaveBeenCalledWith(
      expect.objectContaining({ scope: 'full' }),
    );
  });

  test('POST /api/settings/mcp-tokens forwards explicit read_only scope', async () => {
    createMcpTokenForUserMock.mockResolvedValue({
      id: 'mcp-token-1',
      roleId: 'user',
      name: 'Agent',
      tokenPrefix: 'praetor_mcp_raw',
      scope: 'read_only',
      createdAt: 1000,
      lastUsedAt: null,
    });

    const res = await testApp.inject({
      method: 'POST',
      url: '/api/settings/mcp-tokens',
      headers: authHeader(),
      payload: { name: 'Agent', scope: 'read_only' },
    });

    expect(res.statusCode).toBe(201);
    expect(createMcpTokenForUserMock).toHaveBeenCalledWith(
      expect.objectContaining({ scope: 'read_only' }),
    );
    expect(JSON.parse(res.body).token.scope).toBe('read_only');
  });

  test('POST /api/settings/mcp-tokens rejects unknown scope', async () => {
    const res = await testApp.inject({
      method: 'POST',
      url: '/api/settings/mcp-tokens',
      headers: authHeader(),
      payload: { name: 'Agent', scope: 'admin' },
    });

    expect(res.statusCode).toBe(400);
    expect(createMcpTokenForUserMock).not.toHaveBeenCalled();
  });

  test('POST /api/settings/mcp-tokens rejects when current user has too many active tokens', async () => {
    listMcpTokensForUserMock.mockResolvedValue(
      Array.from({ length: 20 }, (_, i) => ({
        id: `mcp-token-${i}`,
        roleId: 'user',
        name: `Agent ${i}`,
        tokenPrefix: `praetor_mcp_${i}`,
        scope: 'full' as const,
        createdAt: 1000 + i,
        lastUsedAt: null,
      })),
    );

    const res = await testApp.inject({
      method: 'POST',
      url: '/api/settings/mcp-tokens',
      headers: authHeader(),
      payload: { name: 'One too many' },
    });

    expect(res.statusCode).toBe(409);
    expect(JSON.parse(res.body)).toEqual({
      error: 'Maximum active MCP token limit reached',
    });
    expect(createMcpTokenForUserMock).not.toHaveBeenCalled();
    expect(logAuditMock).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'mcp_token.create.conflict',
        entityType: 'mcp_token',
        details: expect.objectContaining({ secondaryLabel: 'token_limit_reached' }),
      }),
    );
  });

  test('DELETE /api/settings/mcp-tokens/:id revokes only current user token', async () => {
    const res = await testApp.inject({
      method: 'DELETE',
      url: '/api/settings/mcp-tokens/mcp-token-1',
      headers: authHeader(),
    });

    expect(res.statusCode).toBe(204);
    expect(res.body).toBe('');
    expect(revokeMcpTokenForUserMock).toHaveBeenCalledWith('mcp-token-1', 'u1');
  });

  test('DELETE /api/settings/mcp-tokens/:id rejects personal access token authentication', async () => {
    const res = await testApp.inject({
      method: 'DELETE',
      url: '/api/settings/mcp-tokens/mcp-token-1',
      headers: patHeader(),
    });

    expect(res.statusCode).toBe(403);
    expect(JSON.parse(res.body).error).toBe('Session authentication required');
    expect(revokeMcpTokenForUserMock).not.toHaveBeenCalled();
  });

  test('DELETE /api/settings/mcp-tokens/:id returns 404 for missing token (audits the denial)', async () => {
    revokeMcpTokenForUserMock.mockResolvedValue(false);

    const res = await testApp.inject({
      method: 'DELETE',
      url: '/api/settings/mcp-tokens/missing',
      headers: authHeader(),
    });

    expect(res.statusCode).toBe(404);
    expect(logAuditMock).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'mcp_token.delete.not_found',
        entityType: 'mcp_token',
        entityId: 'missing',
      }),
    );
  });
});

describe('GET /api/settings/personal-access-token', () => {
  test('200 returns metadata and one-time token when auto-created', async () => {
    findPersonalAccessTokenByUserIdMock.mockResolvedValue(null);
    createPersonalAccessTokenIfMissingMock.mockResolvedValue({
      record: HAPPY_PERSONAL_ACCESS_TOKEN,
      created: true,
    });

    const res = await testApp.inject({
      method: 'GET',
      url: '/api/settings/personal-access-token',
      headers: authHeader(),
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.tokenPrefix).toBe('praetor_pat_abc12345');
    expect(body.createdAt).toBe('2026-05-11T08:00:00.000Z');
    expect(body.updatedAt).toBe('2026-05-11T09:00:00.000Z');
    expect(body.lastUsedAt).toBeNull();
    expect(body.token).toMatch(/^praetor_pat_/);
    expect(findPersonalAccessTokenByUserIdMock).toHaveBeenCalledWith('u1');
    expect(createPersonalAccessTokenIfMissingMock).toHaveBeenCalledTimes(1);
    expect(createPersonalAccessTokenIfMissingMock.mock.calls[0][0]).toBe('u1');
    expect(createPersonalAccessTokenIfMissingMock.mock.calls[0][1]).toMatch(/^[a-f0-9]{64}$/);
    expect(createPersonalAccessTokenIfMissingMock.mock.calls[0][2]).toMatch(/^praetor_pat_/);
  });

  test('200 returns metadata only when token already exists', async () => {
    const res = await testApp.inject({
      method: 'GET',
      url: '/api/settings/personal-access-token',
      headers: authHeader(),
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.tokenPrefix).toBe('praetor_pat_abc12345');
    expect(body.token).toBeUndefined();
    expect(findPersonalAccessTokenByUserIdMock).toHaveBeenCalledWith('u1');
    expect(createPersonalAccessTokenIfMissingMock).not.toHaveBeenCalled();
  });

  test('403 rejects personal access token authentication before loading or creating a token', async () => {
    const res = await testApp.inject({
      method: 'GET',
      url: '/api/settings/personal-access-token',
      headers: patHeader(),
    });

    expect(res.statusCode).toBe(403);
    expect(JSON.parse(res.body).error).toBe('Session authentication required');
    expect(findPersonalAccessTokenByUserIdMock).not.toHaveBeenCalled();
    expect(createPersonalAccessTokenIfMissingMock).not.toHaveBeenCalled();
  });

  test('401 missing token', async () => {
    const res = await testApp.inject({
      method: 'GET',
      url: '/api/settings/personal-access-token',
    });
    expect(res.statusCode).toBe(401);
  });
});

describe('POST /api/settings/personal-access-token/renew', () => {
  test('200 renews the token and returns the new plaintext once', async () => {
    const res = await testApp.inject({
      method: 'POST',
      url: '/api/settings/personal-access-token/renew',
      headers: authHeader(),
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.token).toMatch(/^praetor_pat_/);
    expect(renewPersonalAccessTokenForUserMock).toHaveBeenCalledTimes(1);
    expect(renewPersonalAccessTokenForUserMock.mock.calls[0][0]).toBe('u1');
    expect(renewPersonalAccessTokenForUserMock.mock.calls[0][1]).toMatch(/^[a-f0-9]{64}$/);
    expect(renewPersonalAccessTokenForUserMock.mock.calls[0][2]).toMatch(/^praetor_pat_/);
  });

  test('403 rejects personal access token authentication before renewing the token', async () => {
    const res = await testApp.inject({
      method: 'POST',
      url: '/api/settings/personal-access-token/renew',
      headers: patHeader(),
    });

    expect(res.statusCode).toBe(403);
    expect(JSON.parse(res.body).error).toBe('Session authentication required');
    expect(renewPersonalAccessTokenForUserMock).not.toHaveBeenCalled();
  });

  test('401 missing token', async () => {
    const res = await testApp.inject({
      method: 'POST',
      url: '/api/settings/personal-access-token/renew',
    });
    expect(res.statusCode).toBe(401);
  });
});
