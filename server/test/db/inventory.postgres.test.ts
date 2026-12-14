import { describe, expect, test } from 'bun:test';
import pg from 'pg';
import { getPostgresTestConfig, skipPostgresTest } from '../helpers/postgresTestConfig.ts';

describe.skipIf(skipPostgresTest('RUN_INVENTORY_TEST'))('inventory upgrade', () => {
  test('grants once to existing system managers only, preserving custom roles and assignments', async () => {
    const client = new pg.Client(getPostgresTestConfig());
    await client.connect();
    try {
      await client.query('BEGIN');
      await client.query(`
       CREATE TEMP TABLE roles (id text PRIMARY KEY,is_system boolean);
       CREATE TEMP TABLE role_permissions(role_id text,permission text,PRIMARY KEY(role_id,permission));
       INSERT INTO roles VALUES ('manager',true),('top_manager',true),('user',true),('admin',true),('custom',false);
       INSERT INTO role_permissions VALUES ('custom','projects.manage.view'),('manager','inventory.assets.view')
     `);
      const migration = await Bun.file(
        new URL('../../db/initial/0004_inventory_history_and_permissions.sql', import.meta.url),
      ).text();
      const grants = migration.split('--> statement-breakpoint').at(-1);
      if (!grants) throw new Error('Missing permission grants');
      await client.query(grants);
      await client.query(grants);
      expect(
        (
          await client.query(
            'SELECT role_id, count(*)::int n FROM role_permissions GROUP BY role_id ORDER BY role_id',
          )
        ).rows,
      ).toEqual([
        { role_id: 'custom', n: 1 },
        { role_id: 'manager', n: 7 },
        { role_id: 'top_manager', n: 7 },
      ]);
      expect(
        (await client.query("SELECT permission FROM role_permissions WHERE role_id='custom'")).rows,
      ).toEqual([{ permission: 'projects.manage.view' }]);
    } finally {
      await client.query('ROLLBACK');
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
