import { afterEach, describe, expect, test } from 'bun:test';
import {
  INSECURE_DEFAULT_ADMIN_PASSWORDS,
  INSECURE_DEFAULT_DB_PASSWORDS,
  INSECURE_DEFAULT_DEMO_USER_PASSWORDS,
  INSECURE_DEFAULT_ENCRYPTION_KEYS,
  LOCAL_BOOTSTRAP_ADMIN_PASSWORD,
  readRequiredNonDefaultEnv,
  validateRequiredNonDefaultEnv,
} from '../../utils/runtimeConfig.ts';

const ENV_NAME = 'PRAETOR_RUNTIME_CONFIG_TEST_VALUE';

afterEach(() => {
  delete process.env[ENV_NAME];
});

describe('runtimeConfig', () => {
  test('rejects documented placeholder values', () => {
    process.env[ENV_NAME] = 'change-me-long-random-encryption-key';

    expect(validateRequiredNonDefaultEnv(ENV_NAME, INSECURE_DEFAULT_ENCRYPTION_KEYS)).toBe(
      `${ENV_NAME} must be set to a non-default value.`,
    );
    expect(() => readRequiredNonDefaultEnv(ENV_NAME, INSECURE_DEFAULT_ENCRYPTION_KEYS)).toThrow(
      `${ENV_NAME} must be set to a non-default value.`,
    );
  });

  test('accepts non-placeholder values', () => {
    process.env[ENV_NAME] = 'unique-secret-value';

    expect(validateRequiredNonDefaultEnv(ENV_NAME, INSECURE_DEFAULT_ENCRYPTION_KEYS)).toBeNull();
    expect(readRequiredNonDefaultEnv(ENV_NAME, INSECURE_DEFAULT_ENCRYPTION_KEYS)).toBe(
      'unique-secret-value',
    );
  });

  test('maintains the admin password denylist with every published default', () => {
    expect(INSECURE_DEFAULT_ADMIN_PASSWORDS).toEqual([
      'password',
      'change-me-strong-admin-password',
      LOCAL_BOOTSTRAP_ADMIN_PASSWORD,
    ]);
  });

  test('maintains the database password denylist with every published default', () => {
    expect(INSECURE_DEFAULT_DB_PASSWORDS).toEqual([
      'praetor',
      'tempo',
      'change-me-strong-password',
    ]);
  });

  test('maintains the demo user password denylist with every published legacy default', () => {
    expect(INSECURE_DEFAULT_DEMO_USER_PASSWORDS).toEqual([
      'password',
      'change-me-strong-demo-password',
    ]);
  });
});
