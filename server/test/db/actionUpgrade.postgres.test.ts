import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { migrationsFolder, readMigrations } from '../../db/migrationLedger.ts';
import { runDrizzleMigrationsWithClient } from '../../db/migrationsRunner.ts';
import { getPostgresTestConfig, skipPostgresTest } from '../helpers/postgresTestConfig.ts';

// Reuse the exact release SQL and its hash ledger, including concurrent indexes.
async function installPrevious(client: pg.PoolClient, count: number) {
  const migrationsDir = await mkdtemp(join(tmpdir(), 'praetor-upgrade-'));
  try {
    const journal = await Bun.file(join(migrationsFolder, 'meta/_journal.json')).json();
    journal.entries = journal.entries.slice(0, count);
    await mkdir(join(migrationsDir, 'meta'));
    await writeFile(join(migrationsDir, 'meta/_journal.json'), JSON.stringify(journal));
    for (const entry of journal.entries) {
      const filename = entry.tag + '.sql';
      await copyFile(join(migrationsFolder, filename), join(migrationsDir, filename));
    }
    await runDrizzleMigrationsWithClient(client, { migrationsDir });
  } finally {
    await rm(migrationsDir, { recursive: true, force: true });
  }
}

const secrets = {
  BOOTSTRAP_ADMIN_PASSWORD: crypto.randomUUID(),
  BETTER_AUTH_SECRET: crypto.randomUUID(),
  ENCRYPTION_KEY: crypto.randomUUID(),
};

// Run the real startup path in a subprocess because failures call process.exit(1).
function start(database: string, failure?: string) {
  const result = spawnSync(
    process.execPath,
    [
      '-e',
      `
    import buildApp from './app.ts';
    import { startServer } from './index.ts';
    const app = await buildApp();
    app.server.once('listening', () => console.log('LISTENING_FOR_UPGRADE_TEST'));
    await startServer(app,0);
    await app.close();
    process.exit(0);
  `,
    ],
    {
      cwd: join(import.meta.dirname, '../..'),
      encoding: 'utf8',
      timeout: 30000,
      env: {
        ...process.env,
        NODE_ENV: 'test',
        LOG_LEVEL: 'info',
        LISTEN_HOST: '127.0.0.1',
        DB_NAME: database,
        DEMO_SEEDING: 'false',
        BOOTSTRAP_ADMIN_EMAIL: 'admin@upgrade.example.test',
        ...secrets,
        BETTER_AUTH_URL: 'http://127.0.0.1:3000',
      },
    },
  );
  if (result.error) throw result.error;
  const output = result.stdout + result.stderr;
  if (failure) {
    expect(output).toContain('Failed to start server');
    expect(output).toContain(failure);
    expect(output).not.toContain('LISTENING_FOR_UPGRADE_TEST');
    expect(result.status).toBe(1);
  } else {
    expect(output).toContain('LISTENING_FOR_UPGRADE_TEST');
    expect(result.status).toBe(0);
  }
}

async function inDisposableDatabase(run: (db: pg.PoolClient, database: string) => Promise<void>) {
  const config = getPostgresTestConfig();
  const database = 'rbac_' + crypto.randomUUID().replaceAll('-', '') + '_test';
  const owner = new pg.Client(config);
  await owner.connect();
  try {
    await owner.query('CREATE DATABASE ' + database);
    const pool = new pg.Pool({ ...config, database });
    try {
      const client = await pool.connect();
      try {
        await run(client, database);
      } finally {
        client.release();
      }
    } finally {
      await pool.end();
      await owner.query('DROP DATABASE ' + database);
    }
  } finally {
    await owner.end();
  }
}

describe.skipIf(skipPostgresTest('RUN_ACTION_UPGRADE_TEST'))('Automatic RBAC upgrade', () => {
  for (const [release, count] of [
    ['v0.14.0', 1],
    ['v0.15.0', 13],
    ['sale basis', 14],
  ] as const) {
    test(
      'preserves inventory and custom grants through archive upgrade from ' + release,
      async () => {
        await inDisposableDatabase(async (db, database) => {
          await installPrevious(db, count);
          await db.query(`
          INSERT INTO roles(id,name) VALUES ('archivist','Archivist');
          INSERT INTO role_permissions(role_id,permission) VALUES ('archivist','inventory.assets.history');
          INSERT INTO internal_assets(id,code,type,placement,effective_on) VALUES ('existing','A','pc','personal','2020-03-01');
        `);
          const state = async () =>
            (
              await db.query(
                `SELECT a.*,h.*,r.permission FROM internal_assets a JOIN asset_history h ON h.asset_id=a.id CROSS JOIN role_permissions r WHERE r.role_id='archivist' AND r.permission LIKE 'inventory.%'`,
              )
            ).rows;
          const before = await state();
          expect(before).toHaveLength(1);
          if (count === 14) {
            await db.query('CREATE INDEX idx_asset_archive_event ON internal_assets(code)');
            start(database, 'already exists');
            expect((await db.query("SELECT to_regclass('asset_archive') AS name")).rows).toEqual([
              { name: null },
            ]);
            await db.query('DROP INDEX idx_asset_archive_event');
          }
          start(database);
          expect(await state()).toEqual(before);
          expect((await db.query('SELECT * FROM asset_archive')).rows).toEqual([]);
          await db.query(
            "INSERT INTO asset_archive(id,batch_id,actor_id,code) VALUES ('legacy','b','u1','A')",
          );
          start(database);
          expect(await state()).toEqual(before);
          expect(
            (await db.query('SELECT code,effective_on,returned_on FROM asset_archive')).rows,
          ).toEqual([{ code: 'A', effective_on: null, returned_on: null }]);
          expect(
            (await db.query('SELECT hash FROM drizzle.__drizzle_migrations ORDER BY id')).rows,
          ).toEqual(readMigrations().map(({ hash }) => ({ hash })));
        });
      },
      90000,
    );
  }
  test('boots a fresh installation and refuses traffic when a readiness probe fails', async () => {
    await inDisposableDatabase(async (db, database) => {
      start(database);
      expect((await db.query("SELECT id FROM users WHERE role='admin'")).rows).toEqual([
        { id: 'u1' },
      ]);
      await db.query(
        'ALTER TABLE report_chat_sessions RENAME COLUMN access_scope TO missing_scope',
      );
      start(database, 'Database schema probe failed');
    });
  }, 90000);

  test('upgrades populated #1211 packages, preserving grants and snapshots after retry and restart', async () => {
    await inDisposableDatabase(async (db, database) => {
      await installPrevious(db, 10);
      await db.query(`
        INSERT INTO roles(id,name) VALUES ('editor','Package editor');
        INSERT INTO role_permissions(role_id,permission) VALUES
          ('editor','catalog.internal_listing.view'),('editor','catalog.internal_listing.view_packages'),
          ('editor','catalog.internal_listing.edit_package');
        INSERT INTO products(id,name,product_code) VALUES ('p','Service','S');
        INSERT INTO product_packages(id,name) VALUES ('kit','Existing kit');
        INSERT INTO product_package_items(package_id,product_id,quantity,position) VALUES ('kit','p',2.50,0);
        INSERT INTO clients(id,name) VALUES ('c','Client');
        INSERT INTO sales(id,client_id,client_name) VALUES ('s','c','Client');
        INSERT INTO order_versions(id,order_id,snapshot) VALUES
          ('v','s','{"schemaVersion":1,"items":[{"packageGroup":{"name":"Sold kit","collapsed":true,"instanceId":"a794cd08-b5c0-4c8f-a352-263251740709"}}]}');
      `);
      const rows = async (sql: string) => (await db.query(sql)).rows;
      const state = async () => ({
        packages: await rows(
          'SELECT p.name,i.* FROM product_packages p JOIN product_package_items i ON i.package_id=p.id',
        ),
        grants: await rows(
          "SELECT permission FROM role_permissions WHERE role_id='editor' ORDER BY permission",
        ),
        versions: await rows('SELECT snapshot FROM order_versions'),
      });
      const ledger = () => rows('SELECT hash FROM drizzle.__drizzle_migrations ORDER BY id');
      const original = await state();
      const before = await ledger();
      // A conflicting column must prevent listening and leave the ledger unchanged.
      await db.query('ALTER TABLE product_packages ADD COLUMN notes integer');
      start(database, 'already exists');
      expect(await ledger()).toEqual(before);
      await db.query('ALTER TABLE product_packages DROP COLUMN notes');
      start(database);
      expect(await state()).toEqual(original);
      const catalog = () => rows("SELECT package_code,notes FROM product_packages WHERE id='kit'");
      expect(await catalog()).toEqual([{ package_code: null, notes: null }]);
      await db.query(
        "UPDATE product_packages SET package_code='KIT-1',notes='Internal' WHERE id='kit'",
      );
      start(database);
      expect(await state()).toEqual(original);
      expect(await ledger()).toEqual(readMigrations().map(({ hash }) => ({ hash })));
      expect(await catalog()).toEqual([{ package_code: 'KIT-1', notes: 'Internal' }]);
      await db.query('ALTER TABLE product_packages RENAME COLUMN notes TO missing_notes');
      start(database, 'Database schema probe failed for product_packages');
    });
  }, 90000);

  test('adds unique package codes to a populated notes installation with no backfill', async () => {
    await inDisposableDatabase(async (db, database) => {
      await installPrevious(db, 11);
      await db.query(`
        INSERT INTO product_packages(id, name, notes) VALUES
          ('a', 'Kit A', 'Existing notes'), ('b', 'Kit B', null);
        CREATE INDEX idx_product_packages_code ON product_packages (name);
      `);
      // A collision after ADD COLUMN must roll back both the DDL and the ledger entry.
      start(database, 'already exists');
      expect((await db.query('SELECT * FROM drizzle.__drizzle_migrations')).rowCount).toBe(11);
      expect(
        (await db.query('SELECT * FROM product_packages')).fields.map((f) => f.name),
      ).not.toContain('package_code');
      await db.query('DROP INDEX idx_product_packages_code');
      start(database);
      const catalog = async () =>
        (await db.query('SELECT package_code,notes FROM product_packages ORDER BY id')).rows;
      expect(await catalog()).toEqual([
        { package_code: null, notes: 'Existing notes' },
        { package_code: null, notes: null },
      ]);
      await db.query("UPDATE product_packages SET package_code='PKG_1' WHERE id='a'");
      await expect(
        db.query("UPDATE product_packages SET package_code='PKG_1' WHERE id='b'"),
      ).rejects.toMatchObject({ code: '23505' });
      start(database);
      expect(await catalog()).toEqual([
        { package_code: 'PKG_1', notes: 'Existing notes' },
        { package_code: null, notes: null },
      ]);
      await db.query('ALTER TABLE product_packages RENAME COLUMN package_code TO missing_code');
      start(database, 'Database schema probe failed for product_packages');
    });
  }, 90000);

  test('keeps legacy offer and order lines in creation order across upgrade and restart', async () => {
    await inDisposableDatabase(async (db, database) => {
      await installPrevious(db, 15);
      await db.query(`
        INSERT INTO clients(id,name) VALUES ('c','Client');
        INSERT INTO quotes(id,client_id,client_name,expiration_date,communication_channel_id)
          VALUES ('q','c','Client',CURRENT_DATE,'qcc_email');
        INSERT INTO customer_offers(id,linked_quote_id,client_id,client_name,expiration_date)
          VALUES ('o','q','c','Client',CURRENT_DATE);
        INSERT INTO sales(id,linked_offer_id,client_id,client_name) VALUES ('s','o','c','Client');
        INSERT INTO customer_offer_items(id,offer_id,product_name,created_at)
          VALUES ('z','o','First','2025-01-01'),('a','o','Second','2025-01-02');
        INSERT INTO sale_items(id,sale_id,product_name,created_at)
          VALUES ('z','s','First','2025-01-01'),('a','s','Second','2025-01-02');
      `);
      start(database);
      for (const table of ['customer_offer_items', 'sale_items']) {
        const original = await db.query(
          `SELECT product_name,position FROM ${table} ORDER BY position,created_at,id`,
        );
        expect(original.rows).toEqual([
          { product_name: 'First', position: 0 },
          { product_name: 'Second', position: 0 },
        ]);
        await db.query(`UPDATE ${table} SET position=1 WHERE id='z'`);
      }
      start(database);
      for (const table of ['customer_offer_items', 'sale_items']) {
        const reordered = await db.query(`SELECT id FROM ${table} ORDER BY position,created_at,id`);
        expect(reordered.rows).toEqual([{ id: 'a' }, { id: 'z' }]);
      }
    });
  }, 90000);

  for (const [version, count] of [
    ['v0.14.0', 1],
    ['#1203', 7],
  ] as const) {
    test(
      'upgrades ' + version + ' catalog grants and leaves populated document snapshots intact',
      async () => {
        await inDisposableDatabase(async (db, database) => {
          await installPrevious(db, count);
          await db.query(`
 INSERT INTO auth_bootstrap(id) VALUES ('initial-admin');
 INSERT INTO roles (id,name) VALUES ('catalog','Scoped catalog'),('blind','No read');
 INSERT INTO role_permissions(role_id,permission) VALUES
 ('catalog','catalog.internal_listing.view'),('catalog','catalog.internal_listing.update'),('blind','catalog.internal_listing.create');
 INSERT INTO clients(id,name) VALUES ('c','Client');
 INSERT INTO products(id,name,product_code) VALUES ('p','Service','S');
 INSERT INTO sales(id,client_id,client_name) VALUES ('sale','c','Client');
 INSERT INTO sale_items(id,sale_id,product_id,product_name,quantity,unit_price,discount) VALUES ('line','sale','p','Original',2.50,123.45,10);
 INSERT INTO order_versions(id,order_id,snapshot) VALUES ('ver','sale','{"schemaVersion":1,"items":[{"productName":"Original"}]}');
 `);
          const grants = async () =>
            (
              await db.query(
                "SELECT role_id,permission FROM role_permissions WHERE role_id IN ('catalog','blind') AND permission LIKE 'catalog.internal_listing.%package%' ORDER BY permission",
              )
            ).rows;
          const snapshot = async () =>
            (await db.query("SELECT snapshot FROM order_versions WHERE id='ver'")).rows;
          const original = await snapshot();
          start(database);
          expect(await grants()).toEqual([
            { role_id: 'catalog', permission: 'catalog.internal_listing.edit_package' },
            { role_id: 'catalog', permission: 'catalog.internal_listing.view_packages' },
          ]);
          expect(
            (
              await db.query(
                "SELECT sale_id,product_id,product_name,quantity,unit_price,discount,package_group FROM sale_items WHERE id='line'",
              )
            ).rows,
          ).toEqual([
            {
              sale_id: 'sale',
              product_id: 'p',
              product_name: 'Original',
              quantity: '2.50',
              unit_price: '123.45',
              discount: '10.00',
              package_group: null,
            },
          ]);
          expect(await snapshot()).toEqual(original);
          await db.query(
            "DELETE FROM role_permissions WHERE role_id='catalog' AND permission='catalog.internal_listing.edit_package'",
          );
          start(database);
          expect(await grants()).toHaveLength(1);
          expect(await snapshot()).toEqual(original);
        });
      },
      90000,
    );
  }

  for (const [version, count] of [
    ['v0.14.0', 1],
    ['#1210', 9],
    ['#1213', 10],
    ['#1214', 12],
    ['v0.15.0', 13],
  ] as const) {
    test(
      'preserves ' + version + ' prices and stores fractional cents throughout the customer flow',
      async () => {
        await inDisposableDatabase(async (db, database) => {
          await installPrevious(db, count);
          await db.query(`
          INSERT INTO clients(id,name) VALUES ('c','Client');
          INSERT INTO quotes(id,client_id,client_name,expiration_date,communication_channel_id)
            VALUES ('q','c','Client',CURRENT_DATE,'qcc_email');
          INSERT INTO quote_items(id,quote_id,product_name,quantity,unit_price,discount)
            VALUES ('line','q','Service',12,648.15,10);
          INSERT INTO quote_versions(id,quote_id,snapshot) VALUES
            ('v','q','{"schemaVersion":1,"items":[{"unitPrice":648.15,"quantity":12,"discount":10}]}');
          INSERT INTO customer_offers(id,linked_quote_id,client_id,client_name,expiration_date)
            VALUES ('o','q','c','Client',CURRENT_DATE);
          INSERT INTO customer_offer_items(id,offer_id,product_name,quantity,unit_price,discount)
            VALUES ('line','o','Service',12,648.15,10);
          INSERT INTO sales(id,linked_offer_id,client_id,client_name) VALUES ('s','o','c','Client');
          INSERT INTO sale_items(id,sale_id,product_name,quantity,unit_price,discount)
            VALUES ('line','s','Service',12,648.15,10);
          INSERT INTO invoices(id,linked_sale_id,client_id,client_name,issue_date,due_date)
            VALUES ('i','s','c','Client',CURRENT_DATE,CURRENT_DATE);
          INSERT INTO invoice_items(id,invoice_id,description,quantity,unit_price,discount)
            VALUES ('line','i','Service',12,648.15,10);
        `);
          const tables = ['quote_items', 'customer_offer_items', 'sale_items', 'invoice_items'];
          await db.query(`INSERT INTO products(id,name,product_code,costo,cost_unit)
            VALUES ('rate','Consulting','CONS',100.01,'hours')`);
          const customerLines = tables.slice(0, 3);
          for (const table of customerLines) {
            await db.query(
              `UPDATE ${table} SET product_id='rate',product_cost=10.01,unit_type='days',pricing_semantics_version=2 WHERE id='line'`,
            );
          }
          if (version === 'v0.15.0') {
            for (const table of customerLines) {
              await db.query(
                `UPDATE ${table} SET product_cost_unit='hours',unit_cost_override=79.98 WHERE id='line'`,
              );
            }
          }
          const files = async () =>
            (
              await db.query(
                'SELECT relname,relfilenode FROM pg_class WHERE relname = ANY($1) ORDER BY relname',
                [tables],
              )
            ).rows;
          const snapshot = async () =>
            (await db.query("SELECT snapshot::text FROM quote_versions WHERE id='v'")).rows;
          const original = await snapshot();
          const expectLedger = async () => {
            const ledger = await db.query(
              'SELECT hash,created_at FROM drizzle.__drizzle_migrations ORDER BY id',
            );
            expect(ledger.rows).toEqual(
              readMigrations().map(({ hash, folderMillis }) => ({
                hash,
                created_at: String(folderMillis),
              })),
            );
          };
          const before = await files();
          start(database);
          await expectLedger();
          expect(await snapshot()).toEqual(original);
          expect(await files()).toEqual(before);
          await db.query(`INSERT INTO product_types(id,name,cost_unit) VALUES ('day','Day','days');
            INSERT INTO internal_product_categories(id,name,type,cost_unit) VALUES ('cat','Cat','Day','days')`);
          for (const table of customerLines) {
            const old = await db.query(
              `SELECT product_id,product_cost,product_cost_unit,unit_cost_override,sale_basis,unit_type,pricing_semantics_version FROM ${table} WHERE id='line'`,
            );
            expect(old.rows).toEqual([
              {
                product_id: 'rate',
                product_cost: '10.01',
                product_cost_unit: version === 'v0.15.0' ? 'hours' : null,
                unit_cost_override: version === 'v0.15.0' ? '79.98' : null,
                sale_basis: null,
                unit_type: 'days',
                pricing_semantics_version: 2,
              },
            ]);
          }
          for (const table of tables) {
            const old = await db.query(`SELECT unit_price FROM ${table} WHERE id='line'`);
            expect(old.rows).toEqual([{ unit_price: '648.15' }]);
            await db.query(`UPDATE ${table} SET unit_price=$1 WHERE id='line'`, [
              7000 / (12 * 0.9),
            ]);
          }
          start(database);
          await expectLedger();
          expect(await snapshot()).toEqual(original);
          for (const table of tables) {
            const result = await db.query(
              `SELECT round(quantity * unit_price * (1 - discount / 100), 2) AS net FROM ${table} WHERE id='line'`,
            );
            expect(result.rows).toEqual([{ net: '7000.00' }]);
            await expect(
              db.query(`UPDATE ${table} SET unit_price=10000000000000 WHERE id='line'`),
            ).rejects.toMatchObject({ code: '23514' });
          }
        });
      },
      90000,
    );
  }

  test('preserves equivalent classification names and their assignments from #1202', async () => {
    await inDisposableDatabase(async (db, database) => {
      await installPrevious(db, 5);
      // Both forms were distinct under 0002, including in locales that lowercase É.
      await db.query("INSERT INTO client_classifications(id,name) VALUES ('a',$1),('b',$2)", [
        'Café',
        'CAFE\u0301',
      ]);
      await db.query(`INSERT INTO clients(id,name,classification_id)
        VALUES ('one','One','a'),('two','Two','b')`);
      const assigned = async () =>
        (
          await db.query(`SELECT c.id, c.classification_id, k.name FROM clients c
          JOIN client_classifications k ON c.classification_id=k.id
          WHERE c.id IN ('one', 'two') ORDER BY c.id`)
        ).rows;
      const before = await assigned();
      start(database);
      expect(await assigned()).toEqual(before);
      const duplicate = { code: '23505', constraint: 'idx_client_classifications_name' };
      await expect(
        db.query("INSERT INTO client_classifications(id,name) VALUES ('c',' CAFÉ ')"),
      ).rejects.toMatchObject(duplicate);
      await db.query("UPDATE client_classifications SET name='Tea' WHERE id='a'");
      await expect(
        db.query("UPDATE client_classifications SET name='Café' WHERE id='a'"),
      ).rejects.toMatchObject(duplicate);
      await db.query("UPDATE client_classifications SET name='Coffee' WHERE id='b'");
      await db.query("INSERT INTO client_classifications(id,name) VALUES ('c','Café')");
      const other = new pg.Client({ ...getPostgresTestConfig(), database });
      await other.connect();
      try {
        await db.query("BEGIN; INSERT INTO client_classifications(id,name) VALUES ('d','Thé')");
        const competing = other
          .query("INSERT INTO client_classifications(id,name) VALUES ('e',$1)", ['THE\u0301'])
          .catch((error: unknown) => error);
        await db.query('COMMIT');
        expect(await competing).toMatchObject(duplicate);
      } finally {
        await other.end();
      }
      start(database);
      expect(await assigned()).toEqual([
        { id: 'one', classification_id: 'a', name: 'Tea' },
        { id: 'two', classification_id: 'b', name: 'Coffee' },
      ]);
    });
  }, 90000);

  for (const [version, count] of [
    ['v0.14.0', 1],
    ['#1200', 3],
  ] as const) {
    test(
      'preserves populated ' + version + ' and keeps explicit revocations on restart',
      async () => {
        await inDisposableDatabase(async (db, database) => {
          await installPrevious(db, count);
          await db.query(`
          INSERT INTO auth_bootstrap(id) VALUES ('initial-admin');
          INSERT INTO roles(id,name) VALUES ('scoped','Scoped'),('finance','Finance');
          INSERT INTO role_permissions(role_id,permission) VALUES
            ('scoped','projects.manage.update'),('finance','reports.cost.view');
          INSERT INTO users(id,name,username,role,avatar_initials) VALUES ('local','Local','local','finance','L');
          INSERT INTO users(id,name,username,role,avatar_initials,auth_method,auth_provider_id,auth_issuer,auth_subject)
            VALUES ('sso','SSO','sso','scoped','S','oidc','fixture','https://id.example.test','subject');
          INSERT INTO auth_user(id,name,email,created_at,updated_at) VALUES ('local','Local','local@example.test',now(),now());
          INSERT INTO auth_account(id,account_id,provider_id,user_id,password,created_at,updated_at)
            VALUES ('account','local','credential','local','synthetic-hash',now(),now());
          INSERT INTO user_roles(user_id,role_id) VALUES ('sso','scoped'),('sso','user'),('local','finance');
          INSERT INTO clients(id,name) VALUES ('c','Client');
          INSERT INTO projects(id,name,client_id,revenue) VALUES ('p','Project','c',19283.10);
          INSERT INTO tasks(id,name,project_id,revenue) VALUES ('t','Task','p',1245.75);
          INSERT INTO report_chat_sessions(id,user_id,title) VALUES ('chat','local','Old report');
          INSERT INTO inventory_options(id,kind,name${count === 1 ? '' : ',scope'}) VALUES ('fixture','type','Synthetic'${count === 1 ? '' : ",'personal'"});
          INSERT INTO internal_assets(id,code,amount,type,placement,user_id,effective_on)
            VALUES ('asset','pc',301.25,'fixture','personal','local','2026-01-02');
        `);
          const ledger = async () =>
            (await db.query('SELECT hash FROM drizzle.__drizzle_migrations ORDER BY id')).rows;
          const grants = async (role: string) =>
            (
              await db.query<{ permission: string }>(
                'SELECT permission FROM role_permissions WHERE role_id=$1 ORDER BY permission',
                [role],
              )
            ).rows.map((r) => r.permission);
          const expected = readMigrations().map(({ hash }) => ({ hash }));
          if (count === 3) {
            const before = await ledger();
            await db.query(`
            INSERT INTO client_classifications(id,name) VALUES ('existing','Existing');
            UPDATE clients SET classification_id='existing' WHERE id='c';
            ALTER TABLE report_chat_sessions ADD COLUMN access_scope text;
          `);
            start(database, 'already exists');
            expect(await ledger()).toEqual(before);
            expect(await grants('scoped')).toEqual(['projects.manage.update']);
            await db.query('ALTER TABLE report_chat_sessions DROP COLUMN access_scope');
          }
          start(database);
          expect(await ledger()).toEqual(expected);
          expect(await grants('scoped')).toEqual(
            expect.arrayContaining(['projects.manage.update', 'projects.manage.transition']),
          );
          expect(await grants('scoped')).not.toContain('projects.manage_all.update');
          expect(await grants('user')).not.toContain('projects.economics.view');
          expect(await grants('finance')).toEqual(
            expect.arrayContaining(['reports.cost.view', 'projects.economics.view']),
          );
          expect(
            (
              await db.query(
                `SELECT u.id,u.role,u.auth_method,u.auth_subject,r.role_id FROM users u JOIN user_roles r ON u.id=r.user_id WHERE u.id IN ('local','sso') ORDER BY u.id,r.role_id`,
              )
            ).rows,
          ).toEqual([
            {
              id: 'local',
              role: 'finance',
              auth_method: 'local',
              auth_subject: null,
              role_id: 'finance',
            },
            {
              id: 'sso',
              role: 'scoped',
              auth_method: 'oidc',
              auth_subject: 'subject',
              role_id: 'scoped',
            },
            {
              id: 'sso',
              role: 'scoped',
              auth_method: 'oidc',
              auth_subject: 'subject',
              role_id: 'user',
            },
          ]);
          expect(
            (
              await db.query(
                `SELECT classification_id,p.revenue,t.revenue AS task FROM clients c JOIN projects p ON c.id=p.client_id JOIN tasks t ON t.project_id=p.id WHERE t.id='t'`,
              )
            ).rows,
          ).toEqual([
            {
              classification_id: count === 1 ? 'lead' : 'existing',
              revenue: '19283.10',
              task: '1245.75',
            },
          ]);
          expect(
            (
              await db.query(
                `SELECT a.user_id,a.amount,o.scope FROM internal_assets a JOIN inventory_options o ON o.id=a.type WHERE a.id='asset'`,
              )
            ).rows,
          ).toEqual([{ user_id: 'local', amount: '301.25', scope: 'personal' }]);
          expect(
            (await db.query("SELECT title,access_scope FROM report_chat_sessions WHERE id='chat'"))
              .rows,
          ).toEqual([{ title: 'Old report', access_scope: null }]);
          await db.query(
            "DELETE FROM role_permissions WHERE role_id='finance' AND permission='projects.economics.view'",
          );
          const revoked = await grants('finance');
          expect(revoked).not.toContain('projects.economics.view');
          start(database);
          expect(await grants('finance')).toEqual(revoked);
          expect(
            (await db.query("SELECT password FROM auth_account WHERE user_id='local'")).rows,
          ).toEqual([{ password: 'synthetic-hash' }]);
          expect(await ledger()).toEqual(expected);
        });
      },
      120000,
    );
  }
});
