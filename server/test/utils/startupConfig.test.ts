import { afterEach, beforeEach, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LOCAL_BOOTSTRAP_ADMIN_PASSWORD } from '../../utils/runtimeConfig.ts';

const serverDirectory = join(import.meta.dir, '..', '..');
const defaultEncryptionKey = 'change-me-long-random-encryption-key';
const defaultAuthSecret = 'better-auth-secret-12345678901234567890';
let secretsDirectory: string;

beforeEach(() => {
  secretsDirectory = join(mkdtempSync(join(tmpdir(), 'praetor-startup-')), 'secrets');
});

afterEach(() => {
  rmSync(join(secretsDirectory, '..'), { recursive: true, force: true });
});

const runStartupChecks = async (env: Record<string, string>, startApp = false) => {
  // Use the dev entry point for startup ordering. Keep the validator matrix lightweight.
  const checks = `
    import { assertStartupEncryptionKey } from ${JSON.stringify(join(serverDirectory, 'utils/crypto.ts'))};
    import { readAuthConfig } from ${JSON.stringify(join(serverDirectory, 'auth/config.ts'))};
    assertStartupEncryptionKey();
    readAuthConfig();
  `;
  const args = startApp ? [join(serverDirectory, 'dev.ts')] : ['--eval', checks];
  const child = Bun.spawn([process.execPath, '--no-env-file', ...args], {
    cwd: join(secretsDirectory, '..'),
    env: {
      BETTER_AUTH_SSO_PROVIDERS: 'invalid-json', // Sentinel after checking the origin and secrets.
      PRAETOR_DEVELOPMENT_SECRETS_DIR: secretsDirectory,
      ...env,
    },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code).toBe(1);
  return stdout + stderr;
};

test('startup rejects the sample on a network origin before writing secrets or connecting', async () => {
  const output = await runStartupChecks(
    {
      NODE_ENV: 'development',
      LOG_PRETTY: 'false',
      DB_PASSWORD: 'synthetic-only',
      PRAETOR_COMPOSE_BIND_ADDRESS: '127.0.0.1',
      BETTER_AUTH_URL: 'http://praetor.example.test:3000',
      BOOTSTRAP_ADMIN_EMAIL: 'admin@praetor.test',
      BOOTSTRAP_ADMIN_PASSWORD: LOCAL_BOOTSTRAP_ADMIN_PASSWORD,
    },
    true,
  );
  expect(output).toContain('BOOTSTRAP_ADMIN_PASSWORD');
  expect(output).toContain('loopback');
  expect(output).toContain('openssl rand -base64 24');
  expect(output).not.toContain(LOCAL_BOOTSTRAP_ADMIN_PASSWORD);
  expect(output).not.toContain('PostgreSQL');
  expect(existsSync(secretsDirectory)).toBe(false);
}, 15_000);

test('development accepts omitted or placeholder config and reuses generated secrets', async () => {
  const development = { NODE_ENV: 'development' };
  const results = await Promise.all([
    runStartupChecks(development),
    runStartupChecks({
      ...development,
      ENCRYPTION_KEY: defaultEncryptionKey,
      BETTER_AUTH_SECRET: defaultAuthSecret,
      BETTER_AUTH_URL: '',
    }),
  ]);
  for (const output of results)
    expect(output).toContain('BETTER_AUTH_SSO_PROVIDERS must be a JSON array');

  const encryption = join(secretsDirectory, 'ENCRYPTION_KEY');
  const signing = join(secretsDirectory, 'BETTER_AUTH_SECRET');
  const encryptionValue = readFileSync(encryption, 'utf8');
  const signingValue = readFileSync(signing, 'utf8');
  expect(encryptionValue.length).toBe(64);
  expect(signingValue.length).toBe(64);
  expect(encryptionValue === signingValue).toBe(false);
  expect(statSync(encryption).mode & 0o777).toBe(0o600);
  expect(statSync(signing).mode & 0o777).toBe(0o600);

  expect(await runStartupChecks(development)).toContain('BETTER_AUTH_SSO_PROVIDERS');
  expect(readFileSync(encryption, 'utf8') === encryptionValue).toBe(true);
  expect(readFileSync(signing, 'utf8') === signingValue).toBe(true);
}, 15_000);

test.each(['production', '', 'developement', 'Development', ' development ', 'staging'])(
  'mode %j requires a valid encryption key and does not generate a replacement',
  async (mode) => {
    const output = await runStartupChecks({
      ...(mode && { NODE_ENV: mode }),
      ENCRYPTION_KEY: defaultEncryptionKey,
    });
    expect(output).toContain('ENCRYPTION_KEY must be set to a non-default value');
    expect(existsSync(secretsDirectory)).toBe(false);
  },
  15_000,
);

test('production requires a configured HTTPS origin and valid secrets', async () => {
  const production = {
    NODE_ENV: 'production',
    ENCRYPTION_KEY: 'synthetic-startup-encryption-key',
  };
  const withOrigin = { ...production, BETTER_AUTH_URL: 'https://praetor.example.test' };
  const checks = [
    [{ NODE_ENV: 'production' }, 'ENCRYPTION_KEY must be set to a non-default value'],
    [production, 'BETTER_AUTH_URL must be an HTTPS origin'],
    [{ ...withOrigin, BETTER_AUTH_SECRET: '' }, 'BETTER_AUTH_SECRET must be a stable'],
    [
      { ...withOrigin, BETTER_AUTH_SECRET: defaultAuthSecret },
      'BETTER_AUTH_SECRET must be a stable',
    ],
    [
      { ...withOrigin, BETTER_AUTH_SECRET: 'synthetic-only-A5a5-session-secret-kJ99812' },
      'BETTER_AUTH_SSO_PROVIDERS',
    ],
  ] as const;
  await Promise.all(
    checks.map(async ([env, expected]) => {
      expect(await runStartupChecks(env)).toContain(expected);
    }),
  );
  expect(existsSync(secretsDirectory)).toBe(false);
}, 15_000);
