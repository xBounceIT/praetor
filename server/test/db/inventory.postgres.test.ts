import { describe, expect, test } from 'bun:test';
import pg from 'pg';
import { getPostgresTestConfig, skipPostgresTest } from '../helpers/postgresTestConfig.ts';

describe.skipIf(skipPostgresTest('RUN_INVENTORY_TEST'))('inventory defaults', () => {
  test('seeds asset types and grants inventory permissions only to system managers', async () => {
    const client = new pg.Client(getPostgresTestConfig());
    await client.connect();
    try {
      const types = await client.query(
        "SELECT id FROM inventory_options WHERE kind='type' AND active ORDER BY id",
      );
      expect(types.rows.map(({ id }) => id)).toEqual([
        'monitor',
        'nas',
        'office',
        'other',
        'pc',
        'phone',
        'server',
        'sim',
        'ups',
      ]);
      const grants = await client.query(`
        SELECT role_id, array_agg(permission ORDER BY permission) AS permissions FROM role_permissions
        WHERE permission LIKE 'inventory.%' GROUP BY role_id ORDER BY role_id
      `);
      expect(grants.rows).toEqual(
        ['manager', 'top_manager'].map((role_id) => ({
          role_id,
          permissions: [
            'inventory.assets.create',
            'inventory.assets.update',
            'inventory.assets.view',
            'inventory.catalog.update',
            'inventory.subscriptions.create',
            'inventory.subscriptions.update',
            'inventory.subscriptions.view',
          ],
        })),
      );
    } finally {
      await client.end();
    }
  });
});

describe.skipIf(skipPostgresTest('RUN_INVENTORY_TEST'))('asset history', () => {
  test('account removal releases assets without erasing history or changing unrelated data', async () => {
    const client = new pg.Client(getPostgresTestConfig());
    await client.connect();
    try {
      await client.query('BEGIN');
      await client.query(`
        INSERT INTO users(id,name,username,role,avatar_initials) VALUES('inv-fixture','Fixture','inv-fixture','user','IF');
        INSERT INTO internal_assets(id,code,type,user_id,placement,effective_on)
        VALUES('inv-fixture','fixture-1','sim','inv-fixture','personal','2026-01-10');
        UPDATE internal_assets SET serial='synthetic',version=version+1 WHERE id='inv-fixture';
        DELETE FROM users WHERE id='inv-fixture';
      `);
      expect(
        (
          await client.query(
            "SELECT user_id, version, serial FROM internal_assets WHERE id='inv-fixture'",
          )
        ).rows,
      ).toEqual([{ user_id: null, version: 3, serial: 'synthetic' }]);
      expect(
        (
          await client.query(
            "SELECT version,user_id FROM asset_history WHERE asset_id='inv-fixture' ORDER BY version",
          )
        ).rows,
      ).toEqual([
        { version: 1, user_id: 'inv-fixture' },
        { version: 3, user_id: null },
      ]);
    } finally {
      await client.query('ROLLBACK');
      await client.end();
    }
  });
});
