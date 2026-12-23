import { describe, expect, test } from 'bun:test';
import pg from 'pg';
import { readMigrations } from '../../db/migrationLedger.ts';
import { getPostgresTestConfig, skipPostgresTest } from '../helpers/postgresTestConfig.ts';

describe.skipIf(skipPostgresTest('RUN_INVENTORY_TEST'))('inventory defaults', () => {
  test('splits shared legacy types, preserving inactive links, versions and non-type options', async () => {
    const client = new pg.Client(getPostgresTestConfig());
    await client.connect();
    try {
      // Temporary tables shadow the installed schema and disappear with this connection.
      await client.query(`
        CREATE TEMP TABLE inventory_options(id varchar(50) PRIMARY KEY, kind text, name text, active boolean, version int);
        CREATE UNIQUE INDEX idx_inventory_options_name ON inventory_options(kind, lower(trim(name)));
        CREATE TEMP TABLE internal_assets(type varchar(50) REFERENCES inventory_options(id), placement text, version int);
        INSERT INTO inventory_options VALUES ('x','type','Shared',false,4),('i','type','Stock',true,5),
          ('p','type','Mobile',true,1),('u','type','Unused',false,2),('f','flag','Shared',false,3);
        INSERT INTO internal_assets VALUES ('x','personal',1),('x','transferred',2),('i','internal',1),('p','personal',1);
      `);
      for (const statement of readMigrations()[1].sql) await client.query(statement);
      const links = await client.query(`
        SELECT placement, scope, name, active, o.version, a.version AS revision
        FROM internal_assets a JOIN inventory_options o ON o.id=a.type ORDER BY placement,name`);
      expect(links.rows).toEqual([
        {
          placement: 'internal',
          scope: 'internal',
          name: 'Stock',
          active: true,
          version: 5,
          revision: 1,
        },
        {
          placement: 'personal',
          scope: 'personal',
          name: 'Mobile',
          active: true,
          version: 1,
          revision: 1,
        },
        {
          placement: 'personal',
          scope: 'personal',
          name: 'Shared',
          active: false,
          version: 4,
          revision: 1,
        },
        {
          placement: 'transferred',
          scope: 'internal',
          name: 'Shared',
          active: false,
          version: 4,
          revision: 3,
        },
      ]);
      expect(
        (
          await client.query(
            "SELECT scope, active FROM inventory_options WHERE name='Unused' ORDER BY scope",
          )
        ).rows,
      ).toEqual([
        { scope: 'internal', active: false },
        { scope: 'personal', active: false },
      ]);
      expect(
        (await client.query("SELECT scope,active FROM inventory_options WHERE id='f'")).rows,
      ).toEqual([{ scope: null, active: false }]);
      await expect(
        client.query(
          "INSERT INTO inventory_options VALUES ('z','type',' mobile ',true,1,'personal')",
        ),
      ).rejects.toMatchObject({ code: '23505' });
      await expect(
        client.query("INSERT INTO inventory_options VALUES ('z','type','Missing',true,1,NULL)"),
      ).rejects.toMatchObject({ code: '23514' });
    } finally {
      await client.end();
    }
  });

  test('seeds asset types and grants inventory permissions only to system managers', async () => {
    const client = new pg.Client(getPostgresTestConfig());
    await client.connect();
    try {
      const types = await client.query(
        "SELECT scope, array_agg(name ORDER BY name) AS names FROM inventory_options WHERE kind='type' AND active GROUP BY scope ORDER BY scope",
      );
      expect(types.rows).toEqual([
        { scope: 'internal', names: ['Altro', 'NAS', 'Server', 'UPS'] },
        {
          scope: 'personal',
          names: ['Altro', 'Licenza Office', 'Monitor', 'PC', 'SIM', 'Telefono'],
        },
      ]);
      const grants = await client.query(`
        SELECT role_id, array_agg(permission ORDER BY permission) AS permissions FROM role_permissions
        WHERE permission LIKE 'inventory.%' GROUP BY role_id ORDER BY role_id
      `);
      expect(grants.rows).toEqual(
        ['manager', 'top_manager'].map((role_id) => ({
          role_id,
          permissions: [
            'inventory.assets.add_type',
            'inventory.assets.create',
            'inventory.assets.edit_type',
            'inventory.assets.flags',
            'inventory.assets.history',
            'inventory.assets.remove_type',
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
