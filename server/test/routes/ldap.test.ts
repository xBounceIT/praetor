import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, mock, test } from 'bun:test';
import { X509Certificate } from 'node:crypto';
import type { FastifyInstance, FastifyPluginAsync } from 'fastify';
import type { Response as LightMyRequestResponse } from 'light-my-request';
import selfsigned from 'selfsigned';
import * as realLdapRepo from '../../repositories/ldapRepo.ts';
import * as realRolesRepo from '../../repositories/rolesRepo.ts';
import * as realUsersRepo from '../../repositories/usersRepo.ts';
import { DEFAULT_ROLE_ID } from '../../services/external-auth.ts';
import * as realLdapService from '../../services/ldap.ts';
import * as realAudit from '../../utils/audit.ts';
import { MASKED_SECRET } from '../../utils/crypto.ts';
import { LdapDirectoryChangedError } from '../../utils/ldap-directory-version.ts';
import * as realPermissions from '../../utils/permissions.ts';
import {
  installAuthMiddlewareMock,
  restoreAuthMiddlewareMock,
} from '../helpers/authMiddlewareMock.ts';
import { buildRouteTestApp } from '../helpers/buildRouteTestApp.ts';
import { signToken } from '../helpers/jwt.ts';

const usersRepoSnap = { ...realUsersRepo };
const rolesRepoSnap = { ...realRolesRepo };
const permissionsSnap = { ...realPermissions };
const ldapRepoSnap = { ...realLdapRepo };
const auditSnap = { ...realAudit };
const ldapServiceSnap = { ...(realLdapService as Record<string, unknown>) };

const findAuthUserByIdMock = mock();
const findLoginUserByNormalizedUsernameMock = mock();
const userHasRoleMock = mock();
const getRolePermissionsMock = mock();
const ldapGetMock = mock();
const ldapUpdateMock = mock();
const ldapUpdatePreservingStoredBindPasswordMock = mock();
const findExistingIdsMock = mock();
const logAuditMock = mock(async () => undefined);
const invalidateConfigMock = mock();
const syncUsersMock = mock();
const authenticateWithProfileMock = mock();
const searchUsersMock = mock();
const importUsersMock = mock();

let routePlugin: FastifyPluginAsync;

beforeAll(async () => {
  installAuthMiddlewareMock();

  mock.module('../../repositories/usersRepo.ts', () => ({
    ...usersRepoSnap,
    findAuthUserById: findAuthUserByIdMock,
    findLoginUserByNormalizedUsername: findLoginUserByNormalizedUsernameMock,
  }));
  mock.module('../../repositories/rolesRepo.ts', () => ({
    ...rolesRepoSnap,
    userHasRole: userHasRoleMock,
    findExistingIds: findExistingIdsMock,
  }));
  mock.module('../../utils/permissions.ts', () => ({
    ...permissionsSnap,
    getRolePermissions: getRolePermissionsMock,
  }));
  mock.module('../../repositories/ldapRepo.ts', () => ({
    ...ldapRepoSnap,
    get: ldapGetMock,
    update: ldapUpdateMock,
    updatePreservingStoredBindPassword: ldapUpdatePreservingStoredBindPasswordMock,
  }));
  mock.module('../../utils/audit.ts', () => ({
    ...auditSnap,
    logAudit: logAuditMock,
  }));
  mock.module('../../services/ldap.ts', () => ({
    default: {
      authenticateWithProfile: authenticateWithProfileMock,
      invalidateConfig: invalidateConfigMock,
      syncUsers: syncUsersMock,
      searchUsers: searchUsersMock,
      importUsers: importUsersMock,
    },
  }));

  routePlugin = (await import('../../routes/ldap.ts')).default as FastifyPluginAsync;
});

afterAll(() => {
  restoreAuthMiddlewareMock();
  mock.module('../../repositories/usersRepo.ts', () => usersRepoSnap);
  mock.module('../../repositories/rolesRepo.ts', () => rolesRepoSnap);
  mock.module('../../utils/permissions.ts', () => permissionsSnap);
  mock.module('../../repositories/ldapRepo.ts', () => ldapRepoSnap);
  mock.module('../../utils/audit.ts', () => auditSnap);
  mock.module('../../services/ldap.ts', () => ldapServiceSnap);
});

const HAPPY_USER = {
  id: 'u1',
  name: 'Alice',
  username: 'alice',
  role: 'admin',
  avatarInitials: 'AL',
  isDisabled: false,
  sessionVersion: 1,
};

const BASE_CONFIG: realLdapRepo.LdapConfig = realLdapRepo.DEFAULT_CONFIG;

const allMocks = [
  findAuthUserByIdMock,
  findLoginUserByNormalizedUsernameMock,
  userHasRoleMock,
  getRolePermissionsMock,
  ldapGetMock,
  ldapUpdateMock,
  ldapUpdatePreservingStoredBindPasswordMock,
  findExistingIdsMock,
  logAuditMock,
  invalidateConfigMock,
  syncUsersMock,
  authenticateWithProfileMock,
  searchUsersMock,
  importUsersMock,
];

let testApp: FastifyInstance;
let validPemCert: string;
let validPemCert2: string;

beforeAll(async () => {
  // Generate real, parseable self-signed certs once per file. `selfsigned.generate` is async
  // when called without a callback. Using `selfsigned` (already a server dependency for the
  // dev HTTPS cert) avoids hand-rolled fake PEMs that X509Certificate would correctly reject.
  // `days` is supported at runtime but missing from the package's TS typing.
  type SelfsignedOpts = Parameters<typeof selfsigned.generate>[1];
  const opts: SelfsignedOpts = { keySize: 2048, days: 1 } as SelfsignedOpts;
  const [pems, pems2] = await Promise.all([
    selfsigned.generate([{ name: 'commonName', value: 'praetor-test-ca' }], opts),
    selfsigned.generate([{ name: 'commonName', value: 'praetor-test-ca-2' }], opts),
  ]);
  validPemCert = pems.cert;
  validPemCert2 = pems2.cert;
  // Sanity check: the generated PEMs must round-trip through node:crypto.
  new X509Certificate(validPemCert);
  new X509Certificate(validPemCert2);
});

beforeEach(async () => {
  for (const m of allMocks) m.mockReset();
  findAuthUserByIdMock.mockResolvedValue(HAPPY_USER);
  findLoginUserByNormalizedUsernameMock.mockResolvedValue(null);
  userHasRoleMock.mockResolvedValue(true);
  getRolePermissionsMock.mockResolvedValue([
    'administration.authentication.view',
    'administration.authentication.update',
  ]);
  findExistingIdsMock.mockResolvedValue(new Set<string>());
  ldapGetMock.mockResolvedValue(BASE_CONFIG);
  ldapUpdateMock.mockImplementation(async (patch: Partial<realLdapRepo.LdapConfig>) => {
    // Mirror the repo's COALESCE semantics: undefined keys preserve, defined keys overwrite.
    const merged = { ...BASE_CONFIG };
    for (const [k, v] of Object.entries(patch)) {
      if (v !== undefined) (merged as Record<string, unknown>)[k] = v;
    }
    return merged;
  });
  ldapUpdatePreservingStoredBindPasswordMock.mockImplementation(
    async (patch: Partial<realLdapRepo.LdapConfig>) => {
      const stored = (await ldapGetMock()) ?? BASE_CONFIG;
      if (!stored.bindPassword) return null;
      const merged = { ...stored };
      for (const [k, v] of Object.entries(patch)) {
        if (k === 'bindPassword') continue;
        if (v !== undefined) (merged as Record<string, unknown>)[k] = v;
      }
      return merged;
    },
  );
  logAuditMock.mockImplementation(async () => undefined);
  invalidateConfigMock.mockImplementation(() => {});
  authenticateWithProfileMock.mockResolvedValue({
    authenticated: false,
    groups: [],
    matchedRoleIds: [],
  });
  syncUsersMock.mockResolvedValue({ synced: 0, created: 0 });

  testApp = await buildRouteTestApp(routePlugin, '/api/ldap');
});

afterEach(async () => {
  await testApp.close();
});

const authHeader = () => ({ authorization: `Bearer ${signToken({ userId: 'u1' })}` });

describe('manual LDAP directory import routes', () => {
  const selections = [{ dn: 'uid=alice,dc=test,dc=com', username: 'alice' }];
  const requestDirectory = (path: string, payload: object, authenticated = true) =>
    testApp.inject({
      method: 'POST',
      url: `/api/ldap/users/${path}`,
      headers: authenticated ? authHeader() : {},
      payload,
    });

  beforeEach(() => {
    ldapGetMock.mockResolvedValue({
      ...BASE_CONFIG,
      serverUrl: 'ldap://directory.test',
      baseDn: 'dc=test,dc=com',
      enabled: false,
    });
    searchUsersMock.mockResolvedValue({
      users: [
        { ...selections[0], name: 'Alice', email: '', existing: false, password: 'must not leak' },
      ],
      directoryVersion: 'a'.repeat(64),
      truncated: true,
    });
    importUsersMock.mockResolvedValue({
      created: 1,
      existing: 0,
      failed: 0,
      results: [{ ...selections[0], status: 'created' }],
    });
  });

  test('searches disabled saved LDAP configuration and serializes only safe profile fields', async () => {
    const response = await requestDirectory('search', { query: ' alice ' });
    expect(response.statusCode).toBe(200);
    expect(searchUsersMock).toHaveBeenCalledWith('alice');
    expect(response.json().users[0]).toEqual({
      ...selections[0],
      name: 'Alice',
      email: '',
      existing: false,
    });
    expect(response.json().truncated).toBe(true);
    expect(logAuditMock).not.toHaveBeenCalled();
  });

  test('imports selected users and audits created counts', async () => {
    const response = await requestDirectory('import', {
      users: selections,
      directoryVersion: 'a'.repeat(64),
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ created: 1, failed: 0 });
    expect(importUsersMock).toHaveBeenCalledWith(selections, 'a'.repeat(64));
    expect(logAuditMock).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'ldap.imported', details: { counts: { created: 1 } } }),
    );
  });

  test.each([undefined, '', 'invalid'])(
    'requires a valid search version before importing',
    async (directoryVersion) => {
      const response = await requestDirectory('import', { users: selections, directoryVersion });
      expect(response.statusCode).toBe(400);
      expect(importUsersMock).not.toHaveBeenCalled();
      expect(logAuditMock).not.toHaveBeenCalled();
    },
  );

  test('returns a configuration conflict without auditing a successful import', async () => {
    importUsersMock.mockRejectedValue(new LdapDirectoryChangedError());
    const response = await requestDirectory('import', {
      users: selections,
      directoryVersion: 'a'.repeat(64),
    });
    expect(response.statusCode).toBe(409);
    expect(response.json().errorCode).toBe('ldap_configuration_changed');
    expect(logAuditMock).not.toHaveBeenCalled();
  });

  test.each(['search', 'import'])(
    'requires authentication and update permission for %s',
    async (path) => {
      const payload =
        path === 'search'
          ? { query: 'alice' }
          : { users: selections, directoryVersion: 'a'.repeat(64) };
      expect((await requestDirectory(path, payload, false)).statusCode).toBe(401);
      getRolePermissionsMock.mockResolvedValue(['administration.authentication.view']);
      expect((await requestDirectory(path, payload)).statusCode).toBe(403);
      expect(searchUsersMock).not.toHaveBeenCalled();
      expect(importUsersMock).not.toHaveBeenCalled();
    },
  );

  test.each(['', 'a', '  ', 'a'.repeat(101)])('rejects invalid query %j', async (query) => {
    expect((await requestDirectory('search', { query })).statusCode).toBe(400);
    expect(searchUsersMock).not.toHaveBeenCalled();
  });

  test.each([
    { users: [] },
    { users: [{ dn: ' ', username: 'alice' }] },
    { users: [{ dn: 'uid=alice', username: ' ' }] },
    { users: Array.from({ length: 51 }, (_, i) => ({ dn: `uid=user${i}`, username: `user${i}` })) },
  ])('rejects empty, invalid or oversized import selections', async ({ users }) => {
    expect(
      (await requestDirectory('import', { users, directoryVersion: 'a'.repeat(64) })).statusCode,
    ).toBe(400);
    expect(importUsersMock).not.toHaveBeenCalled();
  });

  test('rejects missing directory configuration without calling LDAP', async () => {
    ldapGetMock.mockResolvedValue(null);
    expect((await requestDirectory('search', { query: 'alice' })).statusCode).toBe(400);
    expect(
      (await requestDirectory('import', { users: selections, directoryVersion: 'a'.repeat(64) }))
        .statusCode,
    ).toBe(400);
    expect(searchUsersMock).not.toHaveBeenCalled();
    expect(importUsersMock).not.toHaveBeenCalled();
  });

  test.each(['search', 'import'])(
    'returns 503 for directory connection errors during %s',
    async (path) => {
      searchUsersMock.mockRejectedValue(new Error('bind failed with secret'));
      importUsersMock.mockRejectedValue(new Error('bind failed with secret'));
      const response = await requestDirectory(
        path,
        path === 'search'
          ? { query: 'alice' }
          : { users: selections, directoryVersion: 'a'.repeat(64) },
      );
      expect(response.statusCode).toBe(503);
      expect(response.body).not.toContain('secret');
      expect(logAuditMock).not.toHaveBeenCalled();
    },
  );
});

const putConfig = (payload: object): Promise<LightMyRequestResponse> =>
  testApp.inject({
    method: 'PUT',
    url: '/api/ldap/config',
    headers: { ...authHeader(), 'content-type': 'application/json' },
    payload,
  });

const testLdapAuth = (payload: object): Promise<LightMyRequestResponse> =>
  testApp.inject({
    method: 'POST',
    url: '/api/ldap/test',
    headers: { ...authHeader(), 'content-type': 'application/json' },
    payload,
  });

const syncLdap = (): Promise<LightMyRequestResponse> =>
  testApp.inject({
    method: 'POST',
    url: '/api/ldap/sync',
    headers: authHeader(),
  });

describe('GET /api/ldap/config', () => {
  test('returns the stored config including tlsCaCertificate', async () => {
    ldapGetMock.mockResolvedValue({ ...BASE_CONFIG, tlsCaCertificate: validPemCert });
    const response = await testApp.inject({
      method: 'GET',
      url: '/api/ldap/config',
      headers: authHeader(),
    });
    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body).tlsCaCertificate).toBe(validPemCert);
  });

  test('masks a stored bindPassword with MASKED_SECRET so the secret never leaves the server', async () => {
    ldapGetMock.mockResolvedValue({ ...BASE_CONFIG, bindPassword: 'super-secret-bind-pw' });
    const response = await testApp.inject({
      method: 'GET',
      url: '/api/ldap/config',
      headers: authHeader(),
    });
    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.bindPassword).toBe(MASKED_SECRET);
    expect(response.body).not.toContain('super-secret-bind-pw');
  });

  test('returns empty bindPassword when none is stored (no spurious mask)', async () => {
    ldapGetMock.mockResolvedValue({ ...BASE_CONFIG, bindPassword: '' });
    const response = await testApp.inject({
      method: 'GET',
      url: '/api/ldap/config',
      headers: authHeader(),
    });
    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body).bindPassword).toBe('');
  });

  test('returns DEFAULT_CONFIG (with empty tlsCaCertificate) when no row exists', async () => {
    ldapGetMock.mockResolvedValue(null);
    const response = await testApp.inject({
      method: 'GET',
      url: '/api/ldap/config',
      headers: authHeader(),
    });
    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body).tlsCaCertificate).toBe('');
  });

  test('returns autoProvisionAll=false by default', async () => {
    ldapGetMock.mockResolvedValue(null);
    const response = await testApp.inject({
      method: 'GET',
      url: '/api/ldap/config',
      headers: authHeader(),
    });
    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body).autoProvisionAll).toBe(false);
  });

  test('returns stored autoProvisionAll=true when set', async () => {
    ldapGetMock.mockResolvedValue({ ...BASE_CONFIG, autoProvisionAll: true });
    const response = await testApp.inject({
      method: 'GET',
      url: '/api/ldap/config',
      headers: authHeader(),
    });
    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body).autoProvisionAll).toBe(true);
  });

  test('returns the default first/last/email attribute names', async () => {
    ldapGetMock.mockResolvedValue(null);
    const response = await testApp.inject({
      method: 'GET',
      url: '/api/ldap/config',
      headers: authHeader(),
    });
    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.firstNameAttribute).toBe('givenName');
    expect(body.lastNameAttribute).toBe('sn');
    expect(body.emailAttribute).toBe('mail');
  });
});

describe('PUT /api/ldap/config - attribute mapping', () => {
  test('forwards trimmed attribute names to ldapRepo.update', async () => {
    const response = await putConfig({
      enabled: false,
      firstNameAttribute: '  preferredName  ',
      lastNameAttribute: 'familyName',
      emailAttribute: 'userPrincipalName',
    });
    expect(response.statusCode).toBe(200);
    const patch = ldapUpdateMock.mock.calls[0][0] as Partial<realLdapRepo.LdapConfig>;
    expect(patch.firstNameAttribute).toBe('preferredName');
    expect(patch.lastNameAttribute).toBe('familyName');
    expect(patch.emailAttribute).toBe('userPrincipalName');
  });

  test('omitting attribute names does not pass the keys to ldapRepo.update', async () => {
    const response = await putConfig({ enabled: false });
    expect(response.statusCode).toBe(200);
    const patch = ldapUpdateMock.mock.calls[0][0] as Partial<realLdapRepo.LdapConfig>;
    expect(patch.firstNameAttribute).toBeUndefined();
    expect(patch.lastNameAttribute).toBeUndefined();
    expect(patch.emailAttribute).toBeUndefined();
  });

  test('returns the updated attribute name in the response', async () => {
    const response = await putConfig({ enabled: false, firstNameAttribute: 'preferredName' });
    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body).firstNameAttribute).toBe('preferredName');
  });
});

describe('PUT /api/ldap/config - bindPassword masking', () => {
  test('bindPassword=MASKED_SECRET is dropped from the patch so the stored secret is preserved', async () => {
    // The client can round-trip the same bindDn it received from GET while keeping the
    // mask sentinel; only the stored password is preserved.
    ldapGetMock.mockResolvedValue({
      ...BASE_CONFIG,
      bindDn: 'cn=admin,dc=example,dc=com',
      bindPassword: 'stored-secret',
    });
    const response = await putConfig({
      enabled: false,
      bindDn: 'cn=admin,dc=example,dc=com',
      bindPassword: MASKED_SECRET,
    });
    expect(response.statusCode).toBe(200);
    expect(ldapUpdateMock).not.toHaveBeenCalled();
    const patch = ldapUpdatePreservingStoredBindPasswordMock.mock
      .calls[0][0] as Partial<realLdapRepo.LdapConfig>;
    expect(patch.bindPassword).toBeUndefined();
    // Unchanged bindDn is omitted from the patch, avoiding a no-op write to that column.
    expect(patch.bindDn).toBeUndefined();
  });

  test('allows a bindDn change when bindPassword is masked by preserving the stored secret', async () => {
    ldapGetMock.mockResolvedValue({
      ...BASE_CONFIG,
      bindDn: 'cn=admin,dc=example,dc=com',
      bindPassword: 'stored-secret',
    });
    const response = await putConfig({
      enabled: false,
      bindDn: 'cn=rotated,dc=example,dc=com',
      bindPassword: MASKED_SECRET,
    });
    expect(response.statusCode).toBe(200);
    expect(ldapUpdateMock).not.toHaveBeenCalled();
    const patch = ldapUpdatePreservingStoredBindPasswordMock.mock
      .calls[0][0] as Partial<realLdapRepo.LdapConfig>;
    expect(patch.bindDn).toBe('cn=rotated,dc=example,dc=com');
    expect(patch.bindPassword).toBeUndefined();
  });

  test('returns 409 if the stored bindPassword is cleared before the masked update writes', async () => {
    ldapGetMock.mockResolvedValue({
      ...BASE_CONFIG,
      bindDn: 'cn=admin,dc=example,dc=com',
      bindPassword: 'stored-secret',
    });
    ldapUpdatePreservingStoredBindPasswordMock.mockResolvedValue(null);
    const response = await putConfig({
      enabled: false,
      bindDn: 'cn=rotated,dc=example,dc=com',
      bindPassword: MASKED_SECRET,
    });
    expect(response.statusCode).toBe(409);
    expect(JSON.parse(response.body)).toEqual({
      error: 'LDAP bind credentials changed while saving; reload the configuration and try again',
      errorCode: 'ldap_bind_credentials_changed',
    });
    expect(ldapUpdateMock).not.toHaveBeenCalled();
    expect(invalidateConfigMock).not.toHaveBeenCalled();
    expect(logAuditMock).not.toHaveBeenCalled();
  });

  test('rejects a masked bindPassword when there is no stored secret to preserve', async () => {
    ldapGetMock.mockResolvedValue({
      ...BASE_CONFIG,
      bindDn: 'cn=admin,dc=example,dc=com',
      bindPassword: '',
    });
    const response = await putConfig({
      enabled: false,
      bindDn: 'cn=rotated,dc=example,dc=com',
      bindPassword: MASKED_SECRET,
    });
    expect(response.statusCode).toBe(400);
    expect(JSON.parse(response.body).error).toContain(
      'bindDn and bindPassword must be provided together',
    );
    expect(ldapUpdateMock).not.toHaveBeenCalled();
    expect(ldapUpdatePreservingStoredBindPasswordMock).not.toHaveBeenCalled();
  });

  test('a real new bindPassword (non-mask) is forwarded to ldapRepo.update', async () => {
    const response = await putConfig({
      enabled: false,
      bindDn: 'cn=admin,dc=example,dc=com',
      bindPassword: 'a-new-secret',
    });
    expect(response.statusCode).toBe(200);
    const patch = ldapUpdateMock.mock.calls[0][0] as Partial<realLdapRepo.LdapConfig>;
    expect(patch.bindPassword).toBe('a-new-secret');
    expect(patch.bindDn).toBe('cn=admin,dc=example,dc=com');
  });

  test('PUT response masks bindPassword in the returned config', async () => {
    ldapUpdateMock.mockImplementation(async () => ({
      ...BASE_CONFIG,
      bindDn: 'cn=admin,dc=example,dc=com',
      bindPassword: 'a-new-secret',
    }));
    const response = await putConfig({
      enabled: false,
      bindDn: 'cn=admin,dc=example,dc=com',
      bindPassword: 'a-new-secret',
    });
    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.bindPassword).toBe(MASKED_SECRET);
    expect(response.body).not.toContain('a-new-secret');
  });
});

describe('PUT /api/ldap/config - autoProvisionAll', () => {
  test('omitting autoProvisionAll does not pass the key to ldapRepo.update', async () => {
    const response = await putConfig({ enabled: false });
    expect(response.statusCode).toBe(200);
    expect(ldapUpdateMock).toHaveBeenCalledTimes(1);
    const patch = ldapUpdateMock.mock.calls[0][0] as Partial<realLdapRepo.LdapConfig>;
    expect(patch.autoProvisionAll).toBeUndefined();
  });

  test('passing autoProvisionAll=true forwards it to ldapRepo.update', async () => {
    const response = await putConfig({ enabled: false, autoProvisionAll: true });
    expect(response.statusCode).toBe(200);
    expect(ldapUpdateMock).toHaveBeenCalledTimes(1);
    const patch = ldapUpdateMock.mock.calls[0][0] as Partial<realLdapRepo.LdapConfig>;
    expect(patch.autoProvisionAll).toBe(true);
  });

  test('passing autoProvisionAll=false forwards it to ldapRepo.update', async () => {
    ldapGetMock.mockResolvedValue({ ...BASE_CONFIG, autoProvisionAll: true });
    const response = await putConfig({ enabled: false, autoProvisionAll: false });
    expect(response.statusCode).toBe(200);
    expect(ldapUpdateMock).toHaveBeenCalledTimes(1);
    const patch = ldapUpdateMock.mock.calls[0][0] as Partial<realLdapRepo.LdapConfig>;
    expect(patch.autoProvisionAll).toBe(false);
  });

  test('invalid enabled value does not update LDAP config', async () => {
    const response = await putConfig({ enabled: 'ture' } as unknown as object);

    expect(response.statusCode).toBe(400);
    expect(ldapUpdateMock).not.toHaveBeenCalled();
  });

  test('invalid autoProvisionAll value does not update LDAP config', async () => {
    const response = await putConfig({
      enabled: false,
      autoProvisionAll: 'ture',
    } as unknown as object);

    expect(response.statusCode).toBe(400);
    expect(ldapUpdateMock).not.toHaveBeenCalled();
  });
});

describe('PUT /api/ldap/config - provisionOnLogin', () => {
  test('omitting provisionOnLogin does not pass the key to ldapRepo.update', async () => {
    const response = await putConfig({ enabled: false });
    expect(response.statusCode).toBe(200);
    expect(ldapUpdateMock).toHaveBeenCalledTimes(1);
    const patch = ldapUpdateMock.mock.calls[0][0] as Partial<realLdapRepo.LdapConfig>;
    expect(patch.provisionOnLogin).toBeUndefined();
  });

  test('passing provisionOnLogin=false forwards it to ldapRepo.update', async () => {
    const response = await putConfig({ enabled: false, provisionOnLogin: false });
    expect(response.statusCode).toBe(200);
    expect(ldapUpdateMock).toHaveBeenCalledTimes(1);
    const patch = ldapUpdateMock.mock.calls[0][0] as Partial<realLdapRepo.LdapConfig>;
    expect(patch.provisionOnLogin).toBe(false);
  });

  test('passing provisionOnLogin=true forwards it to ldapRepo.update', async () => {
    ldapGetMock.mockResolvedValue({ ...BASE_CONFIG, provisionOnLogin: false });
    const response = await putConfig({ enabled: false, provisionOnLogin: true });
    expect(response.statusCode).toBe(200);
    expect(ldapUpdateMock).toHaveBeenCalledTimes(1);
    const patch = ldapUpdateMock.mock.calls[0][0] as Partial<realLdapRepo.LdapConfig>;
    expect(patch.provisionOnLogin).toBe(true);
  });

  test('invalid provisionOnLogin value does not update LDAP config', async () => {
    const response = await putConfig({
      enabled: false,
      provisionOnLogin: 'ture',
    } as unknown as object);

    expect(response.statusCode).toBe(400);
    expect(ldapUpdateMock).not.toHaveBeenCalled();
  });
});

describe('PUT /api/ldap/config - tlsCaCertificate', () => {
  test('omitting tlsCaCertificate does not pass the key to ldapRepo.update', async () => {
    const response = await putConfig({ enabled: false });
    expect(response.statusCode).toBe(200);
    expect(ldapUpdateMock).toHaveBeenCalledTimes(1);
    const patch = ldapUpdateMock.mock.calls[0][0];
    expect(patch).not.toHaveProperty('tlsCaCertificate');
  });

  test('valid PEM is normalized (trimmed + LF + trailing newline) before persistence', async () => {
    const messy = `\n\n${validPemCert.replace(/\n/g, '\r\n')}\n\n`;
    const response = await putConfig({ enabled: false, tlsCaCertificate: messy });
    expect(response.statusCode).toBe(200);
    expect(ldapUpdateMock).toHaveBeenCalledTimes(1);
    const patch = ldapUpdateMock.mock.calls[0][0] as Partial<realLdapRepo.LdapConfig>;
    expect(patch.tlsCaCertificate).not.toContain('\r');
    expect(patch.tlsCaCertificate?.endsWith('\n')).toBe(true);
    expect(patch.tlsCaCertificate?.startsWith('-----BEGIN CERTIFICATE-----')).toBe(true);
  });

  test('empty string clears the field (passes "" to repo.update)', async () => {
    const response = await putConfig({ enabled: false, tlsCaCertificate: '' });
    expect(response.statusCode).toBe(200);
    expect(ldapUpdateMock).toHaveBeenCalledTimes(1);
    const patch = ldapUpdateMock.mock.calls[0][0] as Partial<realLdapRepo.LdapConfig>;
    expect(patch.tlsCaCertificate).toBe('');
  });

  test('null clears the field (treated like empty)', async () => {
    const response = await putConfig({ enabled: false, tlsCaCertificate: null });
    expect(response.statusCode).toBe(200);
    expect(ldapUpdateMock).toHaveBeenCalledTimes(1);
    const patch = ldapUpdateMock.mock.calls[0][0] as Partial<realLdapRepo.LdapConfig>;
    expect(patch.tlsCaCertificate).toBe('');
  });

  test('whitespace-only string is treated as clear', async () => {
    const response = await putConfig({ enabled: false, tlsCaCertificate: '   \n\t  ' });
    expect(response.statusCode).toBe(200);
    expect(ldapUpdateMock).toHaveBeenCalledTimes(1);
    const patch = ldapUpdateMock.mock.calls[0][0] as Partial<realLdapRepo.LdapConfig>;
    expect(patch.tlsCaCertificate).toBe('');
  });

  test('rejects PEM without BEGIN/END CERTIFICATE markers with 400', async () => {
    const response = await putConfig({
      enabled: false,
      tlsCaCertificate: 'not a real cert at all',
    });
    expect(response.statusCode).toBe(400);
    expect(ldapUpdateMock).not.toHaveBeenCalled();
    expect(JSON.parse(response.body).error).toMatch(/PEM-encoded.*BEGIN.*END/i);
  });

  test('rejects PEM with valid markers but garbage body via X509Certificate parse with 400', async () => {
    const malformed =
      '-----BEGIN CERTIFICATE-----\nnot-base64-at-all!@#\n-----END CERTIFICATE-----';
    const response = await putConfig({ enabled: false, tlsCaCertificate: malformed });
    expect(response.statusCode).toBe(400);
    expect(ldapUpdateMock).not.toHaveBeenCalled();
    expect(JSON.parse(response.body).error).toMatch(/not a valid PEM certificate/i);
  });

  test('strips non-CERTIFICATE blocks (incl. accidental PRIVATE KEY) and surrounding text before persistence', async () => {
    const accidentalPrivateKey =
      '-----BEGIN PRIVATE KEY-----\nMIIBVQIBADANBgkqhkiG9w0BAQEFAASCAT8wggE7AgEAAkEA\n-----END PRIVATE KEY-----';
    const payload = [
      '# operator note: trust chain assembled 2026-05-16',
      validPemCert.trim(),
      'free-text-between-blocks',
      accidentalPrivateKey,
      validPemCert2.trim(),
      '# trailing comment',
    ].join('\n');

    const response = await putConfig({ enabled: false, tlsCaCertificate: payload });

    expect(response.statusCode).toBe(200);
    expect(ldapUpdateMock).toHaveBeenCalledTimes(1);
    const patch = ldapUpdateMock.mock.calls[0][0] as Partial<realLdapRepo.LdapConfig>;
    const persisted = patch.tlsCaCertificate ?? '';
    expect(persisted.match(/-----BEGIN CERTIFICATE-----/g)?.length).toBe(2);
    expect(persisted.match(/-----END CERTIFICATE-----/g)?.length).toBe(2);
    expect(persisted).not.toMatch(
      /PRIVATE KEY|operator note|free-text-between-blocks|trailing comment/,
    );
  });

  test('successful update invalidates the LDAP service config cache', async () => {
    const response = await putConfig({ enabled: false, tlsCaCertificate: validPemCert });
    expect(response.statusCode).toBe(200);
    expect(invalidateConfigMock).toHaveBeenCalledTimes(1);
  });

  test('audit details never include the cert content itself', async () => {
    ldapUpdateMock.mockImplementation(async () => ({
      ...BASE_CONFIG,
      tlsCaCertificate: validPemCert,
    }));
    await putConfig({ enabled: false, tlsCaCertificate: validPemCert });
    expect(logAuditMock).toHaveBeenCalledTimes(1);
    const calls = logAuditMock.mock.calls as unknown as { details?: unknown }[][];
    expect(JSON.stringify(calls[0][0].details)).not.toContain('BEGIN CERTIFICATE');
  });
});

describe('POST /api/ldap/test', () => {
  const LDAP_USER = {
    id: 'u-alice',
    name: 'Alice',
    username: 'alice',
    role: 'manager',
    avatarInitials: 'AL',
    isDisabled: false,
    sessionVersion: 1,
    tokenVersion: 1,
    passwordHash: null,
    employeeType: 'app_user' as const,
    authMethod: 'ldap' as const,
    authProviderId: null,
  };

  test('returns the server LDAP authentication profile for valid credentials', async () => {
    authenticateWithProfileMock.mockResolvedValue({
      authenticated: true,
      userDn: 'uid=alice,ou=people,dc=example,dc=com',
      groups: ['cn=admins,ou=groups,dc=example,dc=com'],
      matchedRoleIds: ['admin'],
      canonicalUsername: 'alice',
    });

    const response = await testLdapAuth({ username: ' alice ', password: 'secret' });

    expect(response.statusCode).toBe(200);
    expect(authenticateWithProfileMock).toHaveBeenCalledWith('alice', 'secret', {
      allowDisabledConfig: true,
      reloadConfig: true,
    });
    expect(JSON.parse(response.body)).toEqual({
      success: true,
      authenticated: true,
      username: 'alice',
      message: 'LDAP authentication succeeded',
      userDn: 'uid=alice,ou=people,dc=example,dc=com',
      groups: ['cn=admins,ou=groups,dc=example,dc=com'],
      roleIds: ['admin'],
      roleResolution: 'matched',
    });
  });

  test('sends the untrimmed password to LDAP authentication (#697)', async () => {
    const rawPassword = '   spaces   ';
    authenticateWithProfileMock.mockResolvedValue({
      authenticated: false,
      groups: [],
      matchedRoleIds: [],
    });

    const response = await testLdapAuth({ username: ' alice ', password: rawPassword });

    expect(response.statusCode).toBe(200);
    expect(authenticateWithProfileMock).toHaveBeenCalledWith('alice', rawPassword, {
      allowDisabledConfig: true,
      reloadConfig: true,
    });
  });

  test('returns an unsuccessful server response without groups or roles for failed auth', async () => {
    authenticateWithProfileMock.mockResolvedValue({
      authenticated: false,
      groups: ['cn=admins,ou=groups,dc=example,dc=com'],
      matchedRoleIds: ['admin'],
    });

    const response = await testLdapAuth({ username: 'alice', password: 'wrong' });

    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body)).toMatchObject({
      success: false,
      authenticated: false,
      username: 'alice',
      groups: [],
      roleIds: [],
      roleResolution: 'none',
    });
  });

  // Role mapping is bootstrap-only: existing LDAP users keep their stored role on every
  // login, EVEN when their LDAP groups still match a configured mapping. The tester must
  // report 'preserved' (not 'matched') for an existing LDAP user with a matching group.
  test('reports roleResolution=preserved when groups match a mapping but the user already exists as LDAP-bound', async () => {
    authenticateWithProfileMock.mockResolvedValue({
      authenticated: true,
      userDn: 'uid=alice,ou=people,dc=example,dc=com',
      groups: ['cn=admins,ou=groups,dc=example,dc=com'],
      matchedRoleIds: ['admin'],
      canonicalUsername: 'alice',
    });
    findLoginUserByNormalizedUsernameMock.mockResolvedValue(LDAP_USER);

    const response = await testLdapAuth({ username: 'alice', password: 'secret' });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.roleResolution).toBe('preserved');
    expect(body.roleIds).toEqual(['manager']);
  });

  // #638: existing LDAP-bound users would keep their admin-assigned role on real login
  // when no group maps to a role. Previously the tester wrongly reported DEFAULT_ROLE_ID.
  test('reports roleResolution=preserved with the user current role when no group matched but the user exists and is LDAP-bound', async () => {
    authenticateWithProfileMock.mockResolvedValue({
      authenticated: true,
      userDn: 'uid=alice,ou=people,dc=example,dc=com',
      groups: ['cn=engineers,ou=groups,dc=example,dc=com'],
      matchedRoleIds: [],
      canonicalUsername: 'alice',
    });
    findLoginUserByNormalizedUsernameMock.mockResolvedValue(LDAP_USER);

    const response = await testLdapAuth({ username: 'alice', password: 'secret' });

    expect(response.statusCode).toBe(200);
    expect(findLoginUserByNormalizedUsernameMock).toHaveBeenCalledWith('alice');
    const body = JSON.parse(response.body);
    expect(body.roleResolution).toBe('preserved');
    expect(body.roleIds).toEqual(['manager']);
  });

  // #638 review: real login resolves aliases (UPN / email) via `canonicalUsername` from LDAP
  // before checking for an existing LDAP-bound row (see services/ldap.ts authenticateAndProvision).
  // The tester must do the same fallback, otherwise admins typing `alice@example.com` for a row
  // stored as `alice` would see `default` even though real login would preserve their role.
  test('falls back to canonicalUsername for the existing-user lookup when the typed input is an alias', async () => {
    authenticateWithProfileMock.mockResolvedValue({
      authenticated: true,
      userDn: 'uid=alice,ou=people,dc=example,dc=com',
      groups: ['cn=engineers,ou=groups,dc=example,dc=com'],
      matchedRoleIds: [],
      canonicalUsername: 'alice',
    });
    findLoginUserByNormalizedUsernameMock.mockImplementation(async (username: string) =>
      username === 'alice' ? LDAP_USER : null,
    );

    const response = await testLdapAuth({ username: 'alice@example.com', password: 'secret' });

    expect(response.statusCode).toBe(200);
    expect(findLoginUserByNormalizedUsernameMock).toHaveBeenCalledWith('alice@example.com');
    expect(findLoginUserByNormalizedUsernameMock).toHaveBeenCalledWith('alice');
    const body = JSON.parse(response.body);
    expect(body.roleResolution).toBe('preserved');
    expect(body.roleIds).toEqual(['manager']);
  });

  test('does not duplicate the lookup when canonicalUsername equals the typed input', async () => {
    authenticateWithProfileMock.mockResolvedValue({
      authenticated: true,
      userDn: 'uid=alice,ou=people,dc=example,dc=com',
      groups: ['cn=engineers,ou=groups,dc=example,dc=com'],
      matchedRoleIds: [],
      canonicalUsername: 'alice',
    });
    findLoginUserByNormalizedUsernameMock.mockResolvedValue(null);

    await testLdapAuth({ username: 'alice', password: 'secret' });

    expect(findLoginUserByNormalizedUsernameMock).toHaveBeenCalledTimes(1);
    expect(findLoginUserByNormalizedUsernameMock).toHaveBeenCalledWith('alice');
  });

  test('reports roleResolution=rejected when a typed existing LDAP user differs from the canonical identity', async () => {
    authenticateWithProfileMock.mockResolvedValue({
      authenticated: true,
      userDn: 'uid=attacker,ou=people,dc=example,dc=com',
      groups: ['cn=admins,ou=groups,dc=example,dc=com'],
      matchedRoleIds: ['admin'],
      canonicalUsername: 'attacker',
    });
    findLoginUserByNormalizedUsernameMock.mockResolvedValue(LDAP_USER);

    const response = await testLdapAuth({ username: 'alice', password: 'attacker-secret' });

    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body)).toMatchObject({
      authenticated: true,
      roleResolution: 'rejected',
      roleIds: [],
    });
  });

  // #638: brand-new LDAP users still fall back to DEFAULT_ROLE_ID on real login during
  // first-time provisioning, so the tester must report that for usernames with no local user.
  test('reports roleResolution=default when no group matched and no local user exists', async () => {
    authenticateWithProfileMock.mockResolvedValue({
      authenticated: true,
      userDn: 'uid=bob,ou=people,dc=example,dc=com',
      groups: ['cn=engineers,ou=groups,dc=example,dc=com'],
      matchedRoleIds: [],
    });
    findLoginUserByNormalizedUsernameMock.mockResolvedValue(null);

    const response = await testLdapAuth({ username: 'bob', password: 'secret' });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.roleResolution).toBe('default');
    expect(body.roleIds).toEqual([DEFAULT_ROLE_ID]);
  });

  // #638 review: real login rejects disabled or non-`app_user` rows at the eligibility guard
  // (auth.ts:134) before any role assignment runs, so reporting `preserved` for them would
  // be a lie — admin would expect the user to log in and keep their role, but production
  // would 401 them.
  test('reports roleResolution=rejected when the existing LDAP user is disabled', async () => {
    authenticateWithProfileMock.mockResolvedValue({
      authenticated: true,
      userDn: 'uid=alice,ou=people,dc=example,dc=com',
      groups: ['cn=engineers,ou=groups,dc=example,dc=com'],
      matchedRoleIds: [],
      canonicalUsername: 'alice',
    });
    findLoginUserByNormalizedUsernameMock.mockResolvedValue({ ...LDAP_USER, isDisabled: true });

    const response = await testLdapAuth({ username: 'alice', password: 'secret' });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.roleResolution).toBe('rejected');
    expect(body.roleIds).toEqual([]);
  });

  test('reports roleResolution=rejected when the existing user is not an app_user', async () => {
    authenticateWithProfileMock.mockResolvedValue({
      authenticated: true,
      userDn: 'uid=alice,ou=people,dc=example,dc=com',
      groups: ['cn=engineers,ou=groups,dc=example,dc=com'],
      matchedRoleIds: [],
      canonicalUsername: 'alice',
    });
    findLoginUserByNormalizedUsernameMock.mockResolvedValue({
      ...LDAP_USER,
      employeeType: 'internal' as const,
    });

    const response = await testLdapAuth({ username: 'alice', password: 'secret' });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.roleResolution).toBe('rejected');
    expect(body.roleIds).toEqual([]);
  });

  // #638: a local-auth user with the same username would not even reach LDAP role assignment
  // on real login, so the tester reports the safe default rather than preserving the local
  // role. Treated the same as "no local user" — we do not have a meaningful "current role"
  // to preserve from an LDAP-login perspective.
  test('reports roleResolution=default when no group matched and the local user is not LDAP-bound', async () => {
    authenticateWithProfileMock.mockResolvedValue({
      authenticated: true,
      userDn: 'uid=alice,ou=people,dc=example,dc=com',
      groups: ['cn=engineers,ou=groups,dc=example,dc=com'],
      matchedRoleIds: [],
    });
    findLoginUserByNormalizedUsernameMock.mockResolvedValue({ ...LDAP_USER, authMethod: 'local' });

    const response = await testLdapAuth({ username: 'alice', password: 'secret' });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.roleResolution).toBe('default');
    expect(body.roleIds).toEqual([DEFAULT_ROLE_ID]);
  });

  test('reports roleResolution=none when LDAP connection fails', async () => {
    authenticateWithProfileMock.mockRejectedValue(new Error('connect ECONNREFUSED'));

    const response = await testLdapAuth({ username: 'alice', password: 'secret' });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.authenticated).toBe(false);
    expect(body.roleResolution).toBe('none');
    expect(body.roleIds).toEqual([]);
    expect(body.message).toContain('LDAP server unreachable');
  });

  test('does not look up the local user when authentication fails', async () => {
    authenticateWithProfileMock.mockResolvedValue({
      authenticated: false,
      groups: [],
      matchedRoleIds: [],
    });

    await testLdapAuth({ username: 'alice', password: 'wrong' });

    expect(findLoginUserByNormalizedUsernameMock).not.toHaveBeenCalled();
  });

  test('rejects blank tester credentials before reaching LDAP', async () => {
    const response = await testLdapAuth({ username: '   ', password: 'secret' });

    expect(response.statusCode).toBe(400);
    expect(authenticateWithProfileMock).not.toHaveBeenCalled();
    expect(JSON.parse(response.body).error).toMatch(/username/i);
  });

  test('surfaces the resolved first/last name and email for valid credentials', async () => {
    authenticateWithProfileMock.mockResolvedValue({
      authenticated: true,
      userDn: 'uid=alice,ou=people,dc=example,dc=com',
      firstName: 'Alice',
      lastName: 'Smith',
      email: 'alice@example.com',
      groups: [],
      matchedRoleIds: [],
    });

    const response = await testLdapAuth({ username: 'alice', password: 'secret' });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.firstName).toBe('Alice');
    expect(body.lastName).toBe('Smith');
    expect(body.email).toBe('alice@example.com');
  });

  test('omits the resolved identity from the response when authentication fails', async () => {
    authenticateWithProfileMock.mockResolvedValue({
      authenticated: false,
      firstName: 'Alice',
      lastName: 'Smith',
      email: 'alice@example.com',
      groups: [],
      matchedRoleIds: [],
    });

    const response = await testLdapAuth({ username: 'alice', password: 'wrong' });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.firstName).toBeUndefined();
    expect(body.lastName).toBeUndefined();
    expect(body.email).toBeUndefined();
  });
});

describe('POST /api/ldap/sync', () => {
  test('rejects manual sync when LDAP is disabled without calling the service', async () => {
    ldapGetMock.mockResolvedValue({ ...BASE_CONFIG, enabled: false });

    const response = await syncLdap();

    expect(response.statusCode).toBe(400);
    expect(syncUsersMock).not.toHaveBeenCalled();
    // The denial is audited via `replyError` so investigators can see failed sync attempts.
    expect(logAuditMock).toHaveBeenCalledTimes(1);
    expect(logAuditMock).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'ldap.sync.invalid', entityType: 'ldap_config' }),
    );
    expect(JSON.parse(response.body)).toEqual({
      success: false,
      error: 'LDAP is not enabled',
      errorCode: 'ldap_not_enabled',
    });
  });

  test('returns success and writes an audit entry when LDAP sync completes', async () => {
    ldapGetMock.mockResolvedValue({ ...BASE_CONFIG, enabled: true });
    syncUsersMock.mockResolvedValue({ synced: 2, created: 1 });

    const response = await syncLdap();

    expect(response.statusCode).toBe(200);
    expect(syncUsersMock).toHaveBeenCalledTimes(1);
    expect(logAuditMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(response.body)).toEqual({ success: true, synced: 2, created: 1 });
  });

  test('does not report success when the LDAP service skips sync', async () => {
    ldapGetMock.mockResolvedValue({ ...BASE_CONFIG, enabled: true });
    syncUsersMock.mockResolvedValue({ skipped: true, reason: 'LDAP config not loaded' });

    const response = await syncLdap();

    expect(response.statusCode).toBe(400);
    // The skipped sync is audited so investigators can see when sync was attempted but bailed.
    expect(logAuditMock).toHaveBeenCalledTimes(1);
    expect(logAuditMock).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'ldap.sync.invalid', entityType: 'ldap_config' }),
    );
    expect(JSON.parse(response.body)).toEqual({
      success: false,
      error: 'LDAP config not loaded',
      errorCode: 'ldap_sync_skipped',
      skipped: true,
      reason: 'LDAP config not loaded',
    });
  });

  test('returns a non-success service-unavailable response when LDAP sync fails', async () => {
    ldapGetMock.mockResolvedValue({ ...BASE_CONFIG, enabled: true });
    syncUsersMock.mockRejectedValue(new Error('connect ECONNREFUSED'));

    const response = await syncLdap();

    expect(response.statusCode).toBe(503);
    expect(logAuditMock).not.toHaveBeenCalled();
    expect(JSON.parse(response.body)).toEqual({
      success: false,
      error: 'LDAP sync failed: connect ECONNREFUSED',
      errorCode: 'ldap_sync_failed',
    });
  });
});
