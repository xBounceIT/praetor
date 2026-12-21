import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  allowsLocalBootstrapPassword,
  isValidLoginEmail,
  isValidPassword,
} from '../../auth/config.ts';
import {
  INSECURE_DEFAULT_ADMIN_PASSWORDS,
  INSECURE_DEFAULT_DB_PASSWORDS,
  INSECURE_DEFAULT_DEMO_USER_PASSWORDS,
  LOCAL_BOOTSTRAP_ADMIN_PASSWORD,
} from '../../utils/runtimeConfig.ts';

const repositoryRoot = join(import.meta.dir, '..', '..', '..');
const readRepositoryFile = (path: string): string =>
  readFileSync(join(repositoryRoot, path), 'utf8');

describe('deployment password configuration', () => {
  test.each(['.env.example', 'server/.env.example', 'deploy/.env.customer.example'])(
    '%s uses a database placeholder that runtime validation rejects',
    (path) => {
      const source = readRepositoryFile(path);
      const configuredValue = source.match(/^(?:POSTGRES|DB)_PASSWORD=(.*)$/m)?.[1].trim();

      expect(configuredValue).toBeDefined();
      expect(INSECURE_DEFAULT_DB_PASSWORDS.some((password) => password === configuredValue)).toBe(
        true,
      );
    },
  );

  test.each(['docker-compose.yml', 'deploy/docker-compose.customer.yml'])(
    '%s requires POSTGRES_PASSWORD instead of using a fallback',
    (path) => {
      const source = readRepositoryFile(path);

      expect(source).toContain(`\${POSTGRES_PASSWORD:?POSTGRES_PASSWORD is required}`);
      expect(source).not.toContain(`\${POSTGRES_PASSWORD:-`);
    },
  );

  test('CI database services do not use a published database password', () => {
    const source = readRepositoryFile('.github/workflows/ci.yml');

    for (const knownPassword of INSECURE_DEFAULT_DB_PASSWORDS) {
      expect(source).not.toContain(`DB_PASSWORD: ${knownPassword}`);
      expect(source).not.toContain(`PGPASSWORD: ${knownPassword}`);
    }
    expect(source).toContain(
      's/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=ci-docker-stack-postgres-password/',
    );
  });

  test('the source Compose template supplies valid loopback development bootstrap credentials', () => {
    const env = Object.fromEntries(
      readRepositoryFile('.env.example')
        .split('\n')
        .filter((line) => /^[A-Z_]+=/.test(line))
        .map((line) => line.split('=', 2)),
    );

    expect(env.APP_BIND_ADDRESS).toBe('127.0.0.1');
    expect(env.BETTER_AUTH_URL).toBe(`http://localhost:${env.APP_PORT}`);
    expect(
      allowsLocalBootstrapPassword({ ...env, PRAETOR_COMPOSE_BIND_ADDRESS: env.APP_BIND_ADDRESS }),
    ).toBe(true);
    expect(isValidLoginEmail(env.BOOTSTRAP_ADMIN_EMAIL ?? '')).toBe(true);
    expect(env.BOOTSTRAP_ADMIN_PASSWORD).toBe(LOCAL_BOOTSTRAP_ADMIN_PASSWORD);
    expect(isValidPassword(env.BOOTSTRAP_ADMIN_PASSWORD)).toBe(false);
  });

  test.each(['server/.env.example', 'deploy/.env.customer.example'])(
    '%s leaves the bootstrap admin password for the operator to supply',
    (path) => {
      const source = readRepositoryFile(path);
      const configuredValue = source.match(/^BOOTSTRAP_ADMIN_PASSWORD=(.*)$/m)?.[1].trim();

      expect(configuredValue).toBe('');
      for (const knownPassword of INSECURE_DEFAULT_ADMIN_PASSWORDS) {
        expect(source).not.toContain(`BOOTSTRAP_ADMIN_PASSWORD=${knownPassword}`);
      }
    },
  );

  test.each(['docker-compose.yml', 'deploy/docker-compose.customer.yml'])(
    '%s forwards the optional bootstrap credentials to the backend',
    (path) => {
      const source = readRepositoryFile(path);
      expect(source).toContain(`BOOTSTRAP_ADMIN_EMAIL: \${BOOTSTRAP_ADMIN_EMAIL:-}`);
      expect(source).toContain(`BOOTSTRAP_ADMIN_PASSWORD: \${BOOTSTRAP_ADMIN_PASSWORD:-}`);
    },
  );

  test.each(['.env.example', 'server/.env.example', 'deploy/.env.customer.example'])(
    '%s does not publish an accepted demo user password',
    (path) => {
      const source = readRepositoryFile(path);
      const configuredValue = source.match(/^DEMO_USER_PASSWORD=(.*)$/m)?.[1].trim();

      expect(configuredValue).toBe('');
      for (const knownPassword of INSECURE_DEFAULT_DEMO_USER_PASSWORDS) {
        expect(source).not.toContain(`DEMO_USER_PASSWORD=${knownPassword}`);
      }
    },
  );

  test.each(['docker-compose.yml', 'deploy/docker-compose.customer.yml'])(
    '%s forwards the optional demo user password to the backend',
    (path) => {
      expect(readRepositoryFile(path)).toMatch(
        /DEMO_USER_PASSWORD:\s+'\$\{DEMO_USER_PASSWORD:-\}'/,
      );
    },
  );

  test.each(['docker-compose.yml', 'deploy/docker-compose.customer.yml'])(
    '%s forwards the runtime mode and the published app bind address',
    (path) => {
      const source = readRepositoryFile(path);
      expect(source).toContain(`NODE_ENV: \${NODE_ENV:-production}`);
      expect(source).toContain(`PRAETOR_COMPOSE_BIND_ADDRESS: \${APP_BIND_ADDRESS:-127.0.0.1}`);
    },
  );

  test.each(['docker-compose.yml', 'deploy/docker-compose.customer.yml'])(
    '%s forwards logging, Better Auth, and DB SSL env to the backend',
    (path) => {
      const source = readRepositoryFile(path);

      expect(source).toContain(`LOG_LEVEL: \${LOG_LEVEL:-info}`);
      expect(source).toMatch(/LOG_PRETTY:\s+'\$\{LOG_PRETTY:-\}'/);
      expect(source).toContain(`BETTER_AUTH_SSO_PROVIDERS: \${BETTER_AUTH_SSO_PROVIDERS:-}`);
      expect(source).toContain(
        `BETTER_AUTH_SSO_AUTO_REDIRECT: '\${BETTER_AUTH_SSO_AUTO_REDIRECT:-false}'`,
      );
      expect(source).toContain(
        `BETTER_AUTH_SSO_AUTO_REDIRECT_PROVIDER_ID: \${BETTER_AUTH_SSO_AUTO_REDIRECT_PROVIDER_ID:-}`,
      );
      expect(source).toMatch(/DB_SSL:\s+'\$\{DB_SSL:-\}'/);
      expect(source).toMatch(/DB_SSL_CA:\s+'\$\{DB_SSL_CA:-\}'/);
      expect(source).toMatch(/DB_SSL_CA_FILE:\s+'\$\{DB_SSL_CA_FILE:-\}'/);
    },
  );

  test.each(['BETTER_AUTH_URL', 'BETTER_AUTH_SECRET', 'ENCRYPTION_KEY'])(
    '%s is resolved by the app in source Compose and required by customer Compose',
    (name) => {
      expect(readRepositoryFile('docker-compose.yml')).toContain(`${name}: \${${name}:-}`);
      expect(readRepositoryFile('deploy/docker-compose.customer.yml')).toContain(
        `${name}: \${${name}:?${name} is required}`,
      );
    },
  );

  test.each([
    ['.env.example', 'development'],
    ['deploy/.env.customer.example', 'production'],
    ['server/.env.example', 'development'],
  ])('%s sets NODE_ENV=%s', (path, expected) => {
    const source = readRepositoryFile(path);
    const configuredValue = source.match(/^NODE_ENV=(.*)$/m)?.[1].trim();

    expect(configuredValue).toBe(expected);
  });

  test('README documents the configured bootstrap and demo credentials', () => {
    const source = readRepositoryFile('README.md');

    expect(source).not.toContain('falls back to `password`');
    expect(source).not.toContain('`manager@example.com` / `password`');
    expect(source).not.toContain('`user@example.com` / `password`');
    expect(source).toContain('`BOOTSTRAP_ADMIN_EMAIL`');
    expect(source).toContain('the configured `DEMO_USER_PASSWORD`');
  });

  test('manual demo seed docs point direct server runs at the server environment', () => {
    const readme = readRepositoryFile('README.md');
    expect(readme).toContain('For this direct-server command');
    expect(readme).toContain('`server/.env`');
    expect(readme).toContain('NODE_ENV');
  });
});
