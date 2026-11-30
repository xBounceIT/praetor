import { createDbPoolConfig } from '../../db/config.ts';

// The fixtures write data and some migration fixtures create and drop schemas.
// Require an explicit local disposable target before any connection is made.
export function getPostgresTestConfig() {
  const config = createDbPoolConfig();
  if (
    !config.database?.endsWith('_test') ||
    !['localhost', '127.0.0.1', '::1'].includes(config.host ?? '')
  ) {
    throw new Error('PostgreSQL tests require a loopback database with a name ending in _test.');
  }
  return config;
}

export function skipPostgresTest(legacyFlag: string): boolean {
  return process.env.PRAETOR_POSTGRES_TESTS !== '1' && process.env[legacyFlag] !== '1';
}
