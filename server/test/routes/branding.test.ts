import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, mock, test } from 'bun:test';
import { Readable } from 'node:stream';
import multipart from '@fastify/multipart';
import Fastify, { type FastifyInstance, type FastifyPluginAsync } from 'fastify';
import * as realDrizzle from '../../db/drizzle.ts';
import * as realBrandingRepo from '../../repositories/brandingRepo.ts';
import * as realClientsRepo from '../../repositories/clientsRepo.ts';
import * as realEntriesRepo from '../../repositories/entriesRepo.ts';
import * as realRolesRepo from '../../repositories/rolesRepo.ts';
import * as realUsersRepo from '../../repositories/usersRepo.ts';
import { ajvFormatsPlugin, ajvFormatsPluginOptions } from '../../utils/ajv-formats.ts';
import * as realAudit from '../../utils/audit.ts';
import * as realFileStorage from '../../utils/fileStorage.ts';
import * as realPermissions from '../../utils/permissions.ts';
import {
  installAuthMiddlewareMock,
  restoreAuthMiddlewareMock,
} from '../helpers/authMiddlewareMock.ts';
import { sessionFixture } from '../helpers/sessionFixture.ts';
import { TX_SENTINEL } from '../helpers/txSentinel.ts';
import { makeWithDbTransactionMock } from '../helpers/withDbTransactionMock.ts';

const clientsRepoSnap = { ...realClientsRepo };
const entriesRepoSnap = { ...realEntriesRepo };
const drizzleSnap = { ...realDrizzle };
const usersRepoSnap = { ...realUsersRepo };
const rolesRepoSnap = { ...realRolesRepo };
const permissionsSnap = { ...realPermissions };
const brandingRepoSnap = { ...realBrandingRepo };
const fileStorageSnap = { ...realFileStorage };
const auditSnap = { ...realAudit };

const ensureOwnCompanyClientMock = mock();
const reassignInternalProjectClientsMock = mock();
const { withDbTransactionMock, resetWithDbTransactionMock } = makeWithDbTransactionMock();
const findAuthUserByIdMock = mock();
const userHasRoleMock = mock();
const getRolePermissionsMock = mock();
const getMock = mock();
const setCompanyNameMock = mock();
const compareNameMock = mock();
const setLogoMock = mock();
const clearLogoMock = mock();
const clearLogoWithPreviousMock = mock();
const isAllowedBrandingImageMock = mock();
const saveBrandingLogoMock = mock();
const openBrandingLogoMock = mock();
const deleteBrandingLogoMock = mock();
const logAuditMock = mock(async () => undefined);

// Small limit so the 413 path is exercisable with a tiny payload.
const TEST_MAX_BYTES = 64;

let routePlugin: FastifyPluginAsync;

beforeAll(async () => {
  installAuthMiddlewareMock();

  mock.module('../../repositories/usersRepo.ts', () => ({
    ...usersRepoSnap,
    findAuthUserById: findAuthUserByIdMock,
  }));
  mock.module('../../repositories/rolesRepo.ts', () => ({
    ...rolesRepoSnap,
    userHasRole: userHasRoleMock,
  }));
  mock.module('../../utils/permissions.ts', () => ({
    ...permissionsSnap,
    getRolePermissions: getRolePermissionsMock,
  }));
  mock.module('../../repositories/brandingRepo.ts', () => ({
    ...brandingRepoSnap,
    get: getMock,
    setCompanyName: setCompanyNameMock,
    compareAndSetCompanyName: compareNameMock,
    setLogo: setLogoMock,
    clearLogo: clearLogoMock,
    clearLogoWithPrevious: clearLogoWithPreviousMock,
  }));
  mock.module('../../repositories/clientsRepo.ts', () => ({
    ...clientsRepoSnap,
    ensureOwnCompanyClient: ensureOwnCompanyClientMock,
  }));
  mock.module('../../repositories/entriesRepo.ts', () => ({
    ...entriesRepoSnap,
    reassignInternalProjectClients: reassignInternalProjectClientsMock,
  }));
  mock.module('../../db/drizzle.ts', () => ({
    ...drizzleSnap,
    withDbTransaction: withDbTransactionMock,
  }));
  mock.module('../../utils/fileStorage.ts', () => ({
    ...fileStorageSnap,
    BRANDING_LOGO_MAX_BYTES: TEST_MAX_BYTES,
    isAllowedBrandingImage: isAllowedBrandingImageMock,
    saveBrandingLogo: saveBrandingLogoMock,
    openBrandingLogo: openBrandingLogoMock,
    deleteBrandingLogo: deleteBrandingLogoMock,
  }));
  mock.module('../../utils/audit.ts', () => ({
    ...auditSnap,
    logAudit: logAuditMock,
  }));

  routePlugin = (await import('../../routes/branding.ts')).default as FastifyPluginAsync;
});

afterAll(() => {
  restoreAuthMiddlewareMock();
  mock.module('../../repositories/usersRepo.ts', () => usersRepoSnap);
  mock.module('../../repositories/rolesRepo.ts', () => rolesRepoSnap);
  mock.module('../../utils/permissions.ts', () => permissionsSnap);
  mock.module('../../repositories/brandingRepo.ts', () => brandingRepoSnap);
  mock.module('../../repositories/clientsRepo.ts', () => clientsRepoSnap);
  mock.module('../../repositories/entriesRepo.ts', () => entriesRepoSnap);
  mock.module('../../db/drizzle.ts', () => drizzleSnap);
  mock.module('../../utils/fileStorage.ts', () => fileStorageSnap);
  mock.module('../../utils/audit.ts', () => auditSnap);
});

const allMocks = [
  withDbTransactionMock,
  findAuthUserByIdMock,
  userHasRoleMock,
  getRolePermissionsMock,
  getMock,
  setCompanyNameMock,
  compareNameMock,
  ensureOwnCompanyClientMock,
  reassignInternalProjectClientsMock,
  setLogoMock,
  clearLogoMock,
  clearLogoWithPreviousMock,
  isAllowedBrandingImageMock,
  saveBrandingLogoMock,
  openBrandingLogoMock,
  deleteBrandingLogoMock,
  logAuditMock,
];

const HAPPY_USER = {
  id: 'u1',
  name: 'Alice',
  username: 'alice',
  role: 'manager',
  avatarInitials: 'AL',
  isDisabled: false,
  sessionVersion: 1,
};

let testApp: FastifyInstance;

const buildApp = async (fileSizeLimit = 10 * 1024 * 1024): Promise<FastifyInstance> => {
  const app = Fastify({
    logger: false,
    ajv: { customOptions: {}, plugins: [[ajvFormatsPlugin, ajvFormatsPluginOptions]] },
  });
  app.decorate('rateLimit', () => async () => {});
  await app.register(multipart, { limits: { fileSize: fileSizeLimit, files: 1, fields: 0 } });
  await app.register(routePlugin, { prefix: '/api/branding' });
  await app.ready();
  return app;
};

beforeEach(async () => {
  for (const m of allMocks) m.mockReset();
  findAuthUserByIdMock.mockResolvedValue(HAPPY_USER);
  userHasRoleMock.mockResolvedValue(true);
  resetWithDbTransactionMock();
  ensureOwnCompanyClientMock.mockResolvedValue({ id: 'c-own', name: 'PRAETOR' });
  getRolePermissionsMock.mockResolvedValue([
    'administration.general.brand',
    'administration.general.codes',
    'administration.general.validate',
    'administration.general.update',
  ]);
  logAuditMock.mockImplementation(async () => undefined);
  testApp = await buildApp();
});

afterEach(async () => {
  await testApp.close();
});

const authHeader = () => ({ authorization: `Bearer ${sessionFixture({ userId: 'u1' })}` });

const multipartBody = (filename: string, contentType: string, content: string) => {
  const boundary = '----brandingtestboundary';
  const body = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\n` +
        `Content-Type: ${contentType}\r\n\r\n`,
    ),
    Buffer.from(content),
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return { body, headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } };
};

describe('GET /api/branding (public)', () => {
  test('200 with defaults when no row exists, without a token', async () => {
    getMock.mockResolvedValue(null);

    const res = await testApp.inject({ method: 'GET', url: '/api/branding' });

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual({
      companyName: null,
      hasLogo: false,
      logoUpdatedAt: null,
    });
  });

  test('200 reflects stored name + logo presence with ISO timestamp', async () => {
    const when = new Date('2026-01-02T03:04:05.000Z');
    getMock.mockResolvedValue({
      companyName: 'Acme',
      logoStoredName: 'abc.png',
      logoMimeType: 'image/png',
      logoFileSize: 1234,
      logoUpdatedAt: when,
    });

    const res = await testApp.inject({ method: 'GET', url: '/api/branding' });

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual({
      companyName: 'Acme',
      hasLogo: true,
      logoUpdatedAt: '2026-01-02T03:04:05.000Z',
    });
  });
});

describe('GET /api/branding/logo (public)', () => {
  test('404 when no logo is set', async () => {
    getMock.mockResolvedValue(null);

    const res = await testApp.inject({ method: 'GET', url: '/api/branding/logo' });

    expect(res.statusCode).toBe(404);
    expect(openBrandingLogoMock).not.toHaveBeenCalled();
  });

  test('200 streams the logo with the stored mime and hardening headers', async () => {
    getMock.mockResolvedValue({
      companyName: null,
      logoStoredName: 'abc.svg',
      logoMimeType: 'image/svg+xml',
      logoFileSize: 3,
      logoUpdatedAt: new Date(),
    });
    openBrandingLogoMock.mockResolvedValue({
      stream: Readable.from([Buffer.from('img')]),
      size: 3,
    });

    const res = await testApp.inject({ method: 'GET', url: '/api/branding/logo' });

    expect(res.statusCode).toBe(200);
    expect(openBrandingLogoMock).toHaveBeenCalledWith('abc.svg');
    expect(res.headers['content-type']).toBe('image/svg+xml');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain('sandbox');
  });

  test('404 when the stored file is missing on disk', async () => {
    getMock.mockResolvedValue({
      companyName: null,
      logoStoredName: 'gone.png',
      logoMimeType: 'image/png',
      logoFileSize: 3,
      logoUpdatedAt: new Date(),
    });
    openBrandingLogoMock.mockRejectedValue(new Error('ENOENT'));

    const res = await testApp.inject({ method: 'GET', url: '/api/branding/logo' });

    expect(res.statusCode).toBe(404);
  });
});

describe('PUT /api/branding', () => {
  test('401 without a token', async () => {
    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/branding',
      payload: { companyName: 'Acme' },
    });
    expect(res.statusCode).toBe(401);
    expect(setCompanyNameMock).not.toHaveBeenCalled();
  });

  test('403 without administration.general.update', async () => {
    getRolePermissionsMock.mockResolvedValue([]);

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/branding',
      headers: authHeader(),
      payload: { companyName: 'Acme' },
    });

    expect(res.statusCode).toBe(403);
    expect(setCompanyNameMock).not.toHaveBeenCalled();
  });

  const putName = (companyName: string | null, expectedCompanyName: string | null) =>
    testApp.inject({
      method: 'PUT',
      url: '/api/branding',
      headers: authHeader(),
      payload: { companyName, expectedCompanyName },
    });

  test('two competing guarded name updates admit one winner and preserve an unrelated logo', async () => {
    let current = { companyName: 'Initial', logoStoredName: 'other-tab.png' };
    compareNameMock.mockImplementation(async (name: string, expected: string) => {
      if (expected !== current.companyName) return undefined;
      current = { ...current, companyName: name };
      return current;
    });
    getMock.mockImplementation(async () => current);
    const responses = await Promise.all([putName('A', 'Initial'), putName('B', 'Initial')]);
    expect(responses.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const winner = responses.find((r) => r.statusCode === 200);
    expect(winner?.json()).toMatchObject({ companyName: current.companyName, hasLogo: true });
    expect(ensureOwnCompanyClientMock).toHaveBeenCalledTimes(1);
    expect(ensureOwnCompanyClientMock).toHaveBeenCalledWith(current.companyName, TX_SENTINEL);
    expect(reassignInternalProjectClientsMock).toHaveBeenCalledTimes(1);
    expect(logAuditMock).toHaveBeenCalledTimes(1);
  });

  test('a stale name cannot overwrite the winning tab or synchronize internal clients', async () => {
    const winner = { companyName: 'Winner', logoStoredName: 'logo.png' };
    setCompanyNameMock.mockResolvedValue({ companyName: 'Later' });
    compareNameMock.mockResolvedValue(undefined);
    getMock.mockResolvedValue(winner);
    const response = await putName('Later', 'Original');
    expect(response.statusCode).toBe(409);
    expect(compareNameMock).toHaveBeenCalledWith('Later', 'Original', TX_SENTINEL);
    expect(setCompanyNameMock).not.toHaveBeenCalled();
    expect(ensureOwnCompanyClientMock).not.toHaveBeenCalled();
    expect(reassignInternalProjectClientsMock).not.toHaveBeenCalled();
    expect(logAuditMock).not.toHaveBeenCalled();
  });

  test('a repeated name save returns the current logo without repeating effects', async () => {
    const saved = { companyName: 'First', logoStoredName: null };
    setCompanyNameMock.mockResolvedValue(saved);
    compareNameMock.mockResolvedValueOnce(saved).mockResolvedValueOnce(undefined);
    getMock.mockResolvedValue({ ...saved, logoStoredName: 'new.png' });
    expect((await putName(' First ', null)).statusCode).toBe(200);
    const repeated = await putName('First', null);
    expect(repeated.statusCode).toBe(200);
    expect(repeated.json()).toMatchObject({ companyName: 'First', hasLogo: true });
    expect(compareNameMock).toHaveBeenCalledWith('First', null, TX_SENTINEL);
    expect(ensureOwnCompanyClientMock).toHaveBeenCalledTimes(1);
    expect(reassignInternalProjectClientsMock).toHaveBeenCalledTimes(1);
    expect(logAuditMock).toHaveBeenCalledTimes(1);
  });

  test('a guarded name save propagates a failed entry sync out of the transaction', async () => {
    const failure = new Error('Entry sync failed');
    compareNameMock.mockResolvedValue({ companyName: 'New' });
    reassignInternalProjectClientsMock.mockRejectedValueOnce(failure);
    const response = await putName('New', 'Old');
    expect(response.statusCode).toBe(500);
    expect(withDbTransactionMock).toHaveBeenCalledTimes(1);
    await expect(withDbTransactionMock.mock.results[0].value).rejects.toBe(failure);
    expect(compareNameMock).toHaveBeenCalledWith('New', 'Old', TX_SENTINEL);
    expect(ensureOwnCompanyClientMock).toHaveBeenCalledWith('New', TX_SENTINEL);
    expect(reassignInternalProjectClientsMock).toHaveBeenCalledWith(
      { id: 'c-own', name: 'PRAETOR' },
      TX_SENTINEL,
    );
    expect(logAuditMock).not.toHaveBeenCalled();
  });

  test('a guarded name clear retains the logo and synchronizes the default client', async () => {
    compareNameMock.mockResolvedValue({ companyName: null, logoStoredName: 'current.png' });
    const response = await putName('  ', 'Old');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ companyName: null, hasLogo: true });
    expect(compareNameMock).toHaveBeenCalledWith(null, 'Old', TX_SENTINEL);
    expect(ensureOwnCompanyClientMock).toHaveBeenCalledWith(null, TX_SENTINEL);
    expect(reassignInternalProjectClientsMock).toHaveBeenCalledWith(
      { id: 'c-own', name: 'PRAETOR' },
      TX_SENTINEL,
    );
  });

  test('a guarded name update cannot implicitly clear an omitted field', async () => {
    const response = await testApp.inject({
      method: 'PUT',
      url: '/api/branding',
      headers: authHeader(),
      payload: { expectedCompanyName: 'Old' },
    });
    expect(response.statusCode).toBe(400);
    expect(compareNameMock).not.toHaveBeenCalled();
    expect(ensureOwnCompanyClientMock).not.toHaveBeenCalled();
  });

  test('200 trims the name, emits an audit log', async () => {
    setCompanyNameMock.mockResolvedValue({
      companyName: 'Acme',
      logoStoredName: null,
      logoMimeType: null,
      logoFileSize: null,
      logoUpdatedAt: null,
    });

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/branding',
      headers: authHeader(),
      payload: { companyName: '  Acme  ' },
    });

    expect(res.statusCode).toBe(200);
    expect(setCompanyNameMock).toHaveBeenCalledWith('Acme', TX_SENTINEL);
    expect(ensureOwnCompanyClientMock).toHaveBeenCalledWith('Acme', TX_SENTINEL);
    expect(reassignInternalProjectClientsMock).toHaveBeenCalledWith(
      { id: 'c-own', name: 'PRAETOR' },
      TX_SENTINEL,
    );
    expect(JSON.parse(res.body)).toEqual({
      companyName: 'Acme',
      hasLogo: false,
      logoUpdatedAt: null,
    });
    expect(logAuditMock).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'branding.updated', entityType: 'app_branding' }),
    );
  });

  test('200 stores null when the name is blank', async () => {
    setCompanyNameMock.mockResolvedValue({
      companyName: null,
      logoStoredName: null,
      logoMimeType: null,
      logoFileSize: null,
      logoUpdatedAt: null,
    });

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/branding',
      headers: authHeader(),
      payload: { companyName: '   ' },
    });

    expect(res.statusCode).toBe(200);
    expect(setCompanyNameMock).toHaveBeenCalledWith(null, TX_SENTINEL);
    expect(ensureOwnCompanyClientMock).toHaveBeenCalledWith(null, TX_SENTINEL);
    expect(reassignInternalProjectClientsMock).toHaveBeenCalledWith(
      { id: 'c-own', name: 'PRAETOR' },
      TX_SENTINEL,
    );
  });
});

describe('POST /api/branding/logo', () => {
  test('403 without administration.general.update', async () => {
    getRolePermissionsMock.mockResolvedValue([]);
    const { body, headers } = multipartBody('logo.png', 'image/png', 'img');

    const res = await testApp.inject({
      method: 'POST',
      url: '/api/branding/logo',
      headers: { ...authHeader(), ...headers },
      payload: body,
    });

    expect(res.statusCode).toBe(403);
    expect(saveBrandingLogoMock).not.toHaveBeenCalled();
  });

  test('400 when the request is not multipart', async () => {
    const res = await testApp.inject({
      method: 'POST',
      url: '/api/branding/logo',
      headers: { ...authHeader(), 'content-type': 'application/json' },
      payload: JSON.stringify({ not: 'a file' }),
    });

    expect(res.statusCode).toBe(400);
    expect(saveBrandingLogoMock).not.toHaveBeenCalled();
  });

  test('400 when the multipart body carries no file part', async () => {
    // A multipart body with zero parts (just the closing boundary): request.file() resolves
    // undefined, exercising the `!part` guard at the top of the handler. A non-file *field* part
    // would instead trip the fields:0 limit, so the body must be genuinely empty of parts.
    const boundary = '----brandingtestboundary';
    const res = await testApp.inject({
      method: 'POST',
      url: '/api/branding/logo',
      headers: {
        ...authHeader(),
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: `--${boundary}--\r\n`,
    });

    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).error).toBe('A file is required');
    expect(saveBrandingLogoMock).not.toHaveBeenCalled();
  });

  test('400 for a disallowed image type', async () => {
    isAllowedBrandingImageMock.mockReturnValue(false);
    const { body, headers } = multipartBody('malware.exe', 'application/octet-stream', 'data');

    const res = await testApp.inject({
      method: 'POST',
      url: '/api/branding/logo',
      headers: { ...authHeader(), ...headers },
      payload: body,
    });

    expect(res.statusCode).toBe(400);
    expect(saveBrandingLogoMock).not.toHaveBeenCalled();
  });

  test('413 when the file exceeds the size limit', async () => {
    isAllowedBrandingImageMock.mockReturnValue(true);
    const { body, headers } = multipartBody(
      'logo.png',
      'image/png',
      'a'.repeat(TEST_MAX_BYTES + 1),
    );

    const res = await testApp.inject({
      method: 'POST',
      url: '/api/branding/logo',
      headers: { ...authHeader(), ...headers },
      payload: body,
    });

    expect(res.statusCode).toBe(413);
    expect(saveBrandingLogoMock).not.toHaveBeenCalled();
  });

  test('413 when the multipart stream itself exceeds the limit (FST_REQ_FILE_TOO_LARGE)', async () => {
    // Drives the part.toBuffer() abort branch rather than the manual byteLength guard: the
    // plugin aborts the stream at its own fileSize limit before the body fully materializes.
    isAllowedBrandingImageMock.mockReturnValue(true);
    const smallApp = await buildApp(64);
    try {
      const { body, headers } = multipartBody('logo.png', 'image/png', 'a'.repeat(2048));
      const res = await smallApp.inject({
        method: 'POST',
        url: '/api/branding/logo',
        headers: { ...authHeader(), ...headers },
        payload: body,
      });

      expect(res.statusCode).toBe(413);
      expect(saveBrandingLogoMock).not.toHaveBeenCalled();
    } finally {
      await smallApp.close();
    }
  });

  test('400 for an empty (0-byte) file', async () => {
    isAllowedBrandingImageMock.mockReturnValue(true);
    const { body, headers } = multipartBody('logo.png', 'image/png', '');

    const res = await testApp.inject({
      method: 'POST',
      url: '/api/branding/logo',
      headers: { ...authHeader(), ...headers },
      payload: body,
    });

    expect(res.statusCode).toBe(400);
    expect(saveBrandingLogoMock).not.toHaveBeenCalled();
  });

  test('removes the just-saved file when the DB write fails (no orphan left behind)', async () => {
    isAllowedBrandingImageMock.mockReturnValue(true);
    getMock.mockResolvedValue(null);
    saveBrandingLogoMock.mockResolvedValue({
      storedName: 'new.png',
      size: 3,
      mimeType: 'image/png',
    });
    setLogoMock.mockRejectedValue(new Error('db down'));
    deleteBrandingLogoMock.mockResolvedValue(undefined);

    const { body, headers } = multipartBody('logo.png', 'image/png', 'img');
    const res = await testApp.inject({
      method: 'POST',
      url: '/api/branding/logo',
      headers: { ...authHeader(), ...headers },
      payload: body,
    });

    expect(res.statusCode).toBe(500);
    expect(saveBrandingLogoMock).toHaveBeenCalled();
    expect(deleteBrandingLogoMock).toHaveBeenCalledWith('new.png');
  });

  test('200 saves the new logo, removes the superseded file, emits an audit log', async () => {
    isAllowedBrandingImageMock.mockReturnValue(true);
    getMock.mockResolvedValue({
      companyName: null,
      logoStoredName: 'old.png',
      logoMimeType: 'image/png',
      logoFileSize: 10,
      logoUpdatedAt: new Date(),
    });
    saveBrandingLogoMock.mockResolvedValue({
      storedName: 'new.png',
      size: 3,
      mimeType: 'image/png',
    });
    setLogoMock.mockResolvedValue({
      companyName: null,
      logoStoredName: 'new.png',
      logoMimeType: 'image/png',
      logoFileSize: 3,
      logoUpdatedAt: new Date('2026-02-02T00:00:00.000Z'),
    });
    deleteBrandingLogoMock.mockResolvedValue(undefined);

    const { body, headers } = multipartBody('logo.png', 'image/png', 'img');
    const res = await testApp.inject({
      method: 'POST',
      url: '/api/branding/logo',
      headers: { ...authHeader(), ...headers },
      payload: body,
    });

    expect(res.statusCode).toBe(200);
    expect(saveBrandingLogoMock).toHaveBeenCalled();
    expect(setLogoMock).toHaveBeenCalledWith({
      storedName: 'new.png',
      mimeType: 'image/png',
      fileSize: 3,
    });
    expect(deleteBrandingLogoMock).toHaveBeenCalledWith('old.png');
    expect(JSON.parse(res.body)).toEqual({
      companyName: null,
      hasLogo: true,
      logoUpdatedAt: '2026-02-02T00:00:00.000Z',
    });
    expect(logAuditMock).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'branding.logo.updated', entityType: 'app_branding' }),
    );
  });
});

describe('DELETE /api/branding/logo', () => {
  test('403 without administration.general.update', async () => {
    getRolePermissionsMock.mockResolvedValue([]);

    const res = await testApp.inject({
      method: 'DELETE',
      url: '/api/branding/logo',
      headers: authHeader(),
    });

    expect(res.statusCode).toBe(403);
    expect(clearLogoMock).not.toHaveBeenCalled();
  });

  test('200 clears the row and removes the file', async () => {
    getMock.mockResolvedValue({
      companyName: 'Acme',
      logoStoredName: 'old.png',
      logoMimeType: 'image/png',
      logoFileSize: 10,
      logoUpdatedAt: new Date(),
    });
    clearLogoWithPreviousMock.mockResolvedValue({
      branding: {
        companyName: 'Acme',
        logoStoredName: null,
        logoMimeType: null,
        logoFileSize: null,
        logoUpdatedAt: null,
      },
      previousLogoStoredName: 'old.png',
    });
    deleteBrandingLogoMock.mockResolvedValue(undefined);

    const res = await testApp.inject({
      method: 'DELETE',
      url: '/api/branding/logo',
      headers: authHeader(),
    });

    expect(res.statusCode).toBe(200);
    expect(clearLogoWithPreviousMock).toHaveBeenCalled();
    expect(deleteBrandingLogoMock).toHaveBeenCalledWith('old.png');
    expect(JSON.parse(res.body)).toEqual({
      companyName: 'Acme',
      hasLogo: false,
      logoUpdatedAt: null,
    });
    expect(logAuditMock).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'branding.logo.removed', entityType: 'app_branding' }),
    );
  });
});
