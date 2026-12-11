import { describe, expect, test } from 'bun:test';

const migrationSql = await Bun.file(
  new URL('../../db/migrations/0104_add_first_login_tip.sql', import.meta.url),
).text();

describe('migration 0104 first-login tip', () => {
  test('marks legacy users without an unbounded table update', () => {
    const addColumn = migrationSql.indexOf(
      'ADD COLUMN "first_login_at" timestamp DEFAULT TIMESTAMP \'1970-01-01 00:00:00\'',
    );
    const dropDefault = migrationSql.indexOf('ALTER COLUMN "first_login_at" DROP DEFAULT');

    expect(addColumn).toBeGreaterThan(-1);
    expect(dropDefault).toBeGreaterThan(addColumn);
    expect(migrationSql).not.toContain('UPDATE "users"');
    expect(migrationSql).not.toContain('"first_login_at" timestamp NOT NULL');
  });

  test('removes the legacy default so future users remain unclaimed', () => {
    expect(migrationSql).toContain('ALTER COLUMN "first_login_at" DROP DEFAULT');
  });
});
