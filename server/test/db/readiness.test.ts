import { describe, expect, test } from 'bun:test';
import { sql } from 'drizzle-orm';
import { readMigrations } from '../../db/migrationLedger.ts';
import {
  type DbReadinessProbe,
  schemaReadinessProbes,
  verifyDbReadiness,
} from '../../db/readiness.ts';
import { setupTestDb } from '../helpers/fakeExecutor.ts';

const applied = readMigrations().map(({ hash }) => ({ hash }));
const probe: DbReadinessProbe = {
  name: 'users',
  run: (db) => db.execute(sql`SELECT * FROM users LIMIT 0`),
};

describe('verifyDbReadiness', () => {
  test('default schema probes include project_rules', () => {
    expect(schemaReadinessProbes.some((probe) => probe.name === 'project_rules')).toBe(true);
  });

  test('succeeds when migrations are complete and probes pass', async () => {
    const { exec, testDb } = setupTestDb();
    exec.enqueue({ rows: [{ ok: 1 }] });
    exec.enqueue({ rows: applied });
    exec.enqueue({ rows: [] });

    expect(await verifyDbReadiness({ exec: testDb, probes: [probe] })).toEqual({
      appliedMigrations: applied.length,
      expectedMigrations: applied.length,
      probedTables: ['users'],
    });
  });

  test('fails when the database is missing applied migration rows', async () => {
    const { exec, testDb } = setupTestDb();
    exec.enqueue({ rows: [{ ok: 1 }] });
    exec.enqueue({ rows: applied.slice(0, -1) });
    await expect(verifyDbReadiness({ exec: testDb, probes: [] })).rejects.toThrow(
      'Database migrations incomplete',
    );
  });

  test('rejects a different baseline even with the expected row count', async () => {
    const { exec, testDb } = setupTestDb();
    exec.enqueue({ rows: [{ ok: 1 }] });
    exec.enqueue({ rows: [{ hash: 'foreign' }, ...applied.slice(1)] });
    await expect(verifyDbReadiness({ exec: testDb, probes: [] })).rejects.toThrow(
      'applied migration hashes that do not match',
    );
  });

  test('fails with the probe name when a table probe throws', async () => {
    const { exec, testDb } = setupTestDb();
    exec.enqueue({ rows: [{ ok: 1 }] });
    exec.enqueue({ rows: applied });
    const broken = {
      name: 'users',
      run: async () => {
        throw new Error('relation "users" does not exist');
      },
    };
    await expect(verifyDbReadiness({ exec: testDb, probes: [broken] })).rejects.toThrow(
      'Database schema probe failed for users',
    );
  });
});
