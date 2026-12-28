import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import pg from 'pg';
import { readMigrations } from '../../db/migrationLedger.ts';
import { getPostgresTestConfig } from '../helpers/postgresTestConfig.ts';

const releaseServers = [
  ['v0.14.0', process.env.PRAETOR_V0140_SERVER, 'UTF8'],
  ['v0.14.0', process.env.PRAETOR_V0140_SERVER, 'LATIN9'],
  ['v0.15.0', process.env.PRAETOR_V0150_SERVER, 'UTF8'],
  ['v0.15.1', process.env.PRAETOR_V0151_SERVER, 'UTF8'],
  ['main', process.env.PRAETOR_BASE_SERVER, 'UTF8'],
] as const;
const candidate = resolve(import.meta.dirname, '../..');

// Use each checkout's own startup, dependencies and migration journal. Only
// omit the static frontend so the database job needs no SPA or docs build.
const boot = `
  import { startServer } from './index.ts';
  import buildApp from './app.ts';
  const app = await buildApp();
  app.server.once('listening', () => console.log('LISTENING'));
  await startServer(app, 0);
  const response = await fetch(app.listeningOrigin + '/api/health');
  await app.close();
  process.exit(response.ok ? 0 : 2);
`;

for (const [version, previous, encoding] of releaseServers) {
  test.skipIf(!previous)(
    `${version} startup upgrade recovers from interruption (${encoding})`,
    async () => {
      const config = getPostgresTestConfig();
      const database = 'upgrade_' + randomUUID().replaceAll('-', '') + '_test';
      const admin = new pg.Client(config);
      const client = new pg.Client({ ...config, database });
      const authSecret = randomUUID() + randomUUID();
      const encryptionKey = randomUUID();
      const start = (cwd: string, interrupt = false) => {
        const result = spawnSync(process.execPath, ['-e', boot], {
          cwd,
          env: {
            ...process.env,
            NODE_ENV: 'test',
            LISTEN_HOST: '127.0.0.1',
            DB_HOST: config.host,
            DB_PORT: String(config.port),
            DB_NAME: database,
            DEMO_SEEDING: 'false',
            BETTER_AUTH_URL: 'http://127.0.0.1:3000',
            BETTER_AUTH_SSO_PROVIDERS: '[]',
            BETTER_AUTH_SECRET: authSecret,
            ENCRYPTION_KEY: encryptionKey,
            BOOTSTRAP_ADMIN_EMAIL: cwd === previous ? 'admin@upgrade.test' : '',
            BOOTSTRAP_ADMIN_PASSWORD: cwd === previous ? randomUUID() : '',
            PGOPTIONS: interrupt ? '-c lock_timeout=500ms' : '',
            LOG_LEVEL: 'error',
          },
          encoding: 'utf8',
          timeout: 30_000,
        });
        if (result.error) throw result.error;
        expect(result.status, result.stdout + result.stderr).toBe(interrupt ? 1 : 0);
        expect(result.stdout.includes('LISTENING')).toBe(!interrupt);
      };
      const rows = async (sql: string) => (await client.query(sql)).rows;
      const ledger = () =>
        rows('SELECT hash,created_at FROM drizzle.__drizzle_migrations ORDER BY id');
      const index = () =>
        rows(`SELECT indisvalid, indisready FROM pg_index
          WHERE indexrelid='public.idx_internal_assets_type'::regclass`);
      const grants = () =>
        rows(`SELECT u.role, ur.role_id, p.permission
          FROM users u JOIN user_roles ur ON ur.user_id=u.id
          JOIN role_permissions p ON p.role_id=ur.role_id
          WHERE u.id='member' ORDER BY 2,3`);
      const assets = () =>
        rows(`SELECT a.id,a.type,a.version,o.scope,o.name,o.active FROM internal_assets a
          JOIN inventory_options o ON a.type=o.id ORDER BY a.id`);

      await admin.connect();
      try {
        await admin.query(
          `CREATE DATABASE ${database} TEMPLATE template0 LOCALE 'C' ENCODING '${encoding}'`,
        );
        try {
          if (!previous) throw new Error('Missing release server');
          start(previous);
          await client.connect();
          const baseline = await ledger();
          await client.query(`
            INSERT INTO inventory_options(id,kind,name) VALUES ('legacy-flag','flag','Existing');
            INSERT INTO inventory_user_flags(user_id,flag_id) VALUES ('u1','legacy-flag');
          `);
          // The obsolete compact_view toggle must never opt an existing account in.
          await client.query(`UPDATE settings SET language='it', compact_view=true,
            ril_weekday_transfer_defaults='{"monday":"Office"}', default_table_rows_per_page=20
            WHERE user_id='u1'`);
          const previousSettings = await rows("SELECT * FROM settings WHERE user_id='u1'");
          expect(previousSettings).toHaveLength(1);
          const checkPreferencesAndFlag = async () => {
            expect(await rows("SELECT * FROM settings WHERE user_id='u1'")).toEqual([
              { ...previousSettings[0], density: 'standard' },
            ]);
            expect(
              await rows("SELECT user_id FROM inventory_user_flags WHERE flag_id='legacy-flag'"),
            ).toEqual([{ user_id: 'u1' }]);
            expect(
              await rows("SELECT * FROM inventory_flag_versions WHERE flag_id='legacy-flag'"),
            ).toEqual([]);
          };

          await client.query(`
            INSERT INTO clients(id,name) VALUES ('doc-client','Customer');
            INSERT INTO projects(id,name,client_id) VALUES ('legacy-rec','Schedule','doc-client');
            INSERT INTO time_entries(id,user_id,date,client_id,client_name,project_id,project_name,task,is_placeholder,version,notes)
            VALUES ('manual','u1',CURRENT_DATE,'doc-client','Customer','legacy-rec','Schedule','Legacy',true,2,'keep'),
                   ('generated','u1',CURRENT_DATE,'doc-client','Customer','legacy-rec','Schedule','Generated',true,1,'template');
            INSERT INTO sales(id,client_id,client_name,discount) VALUES ('doc-order','doc-client','Customer',18);
            INSERT INTO invoices(id,linked_sale_id,client_id,client_name,issue_date,due_date,total,amount_paid)
            VALUES ('doc-inv','doc-order','doc-client','Customer',CURRENT_DATE,CURRENT_DATE,100,70);
            INSERT INTO invoice_items(id,invoice_id,description,unit_price)
            VALUES ('z','doc-inv','Last',40),('a','doc-inv','First',60);
          `);
          // Starting with 0021 the old writer already records manual edits.
          if (baseline.length >= 22) {
            await client.query("UPDATE time_entries SET manually_edited=true WHERE id='manual'");
          }
          const documents = () =>
            rows(`SELECT s.discount,i.linked_sale_id,i.total,i.amount_paid FROM sales s
            JOIN invoices i ON i.linked_sale_id=s.id WHERE i.id='doc-inv'`);
          const originalDocuments = await documents();
          const checkDocuments = async () => {
            expect(
              await rows(
                "SELECT id, notes, manually_edited FROM time_entries WHERE project_id='legacy-rec' ORDER BY id",
              ),
            ).toEqual([
              { id: 'generated', notes: 'template', manually_edited: false },
              { id: 'manual', notes: 'keep', manually_edited: true },
            ]);
            expect(
              await rows(
                "SELECT id,position,unit_price::int AS price FROM invoice_items WHERE invoice_id='doc-inv' ORDER BY position,created_at,id",
              ),
            ).toEqual([
              { id: 'a', position: 0, price: 60 },
              { id: 'z', position: 0, price: 40 },
            ]);
            expect(await documents()).toEqual(originalDocuments);
            expect(
              await rows(`SELECT i.linked_sale_id,i.total::int,i.amount_paid::int,i.order_discount::int,
              i.order_discount_type, array_agg(l.id ORDER BY l.position,l.created_at,l.id) AS lines
              FROM supplier_invoices i JOIN supplier_invoice_items l ON i.id=l.invoice_id
              WHERE i.id='legacy-inv' GROUP BY i.id`),
            ).toEqual([
              {
                linked_sale_id: 'legacy-order',
                total: 100,
                amount_paid: 30,
                order_discount: 0,
                order_discount_type: 'percentage',
                lines: ['a', 'z'],
              },
            ]);
            const update = () =>
              rows(
                "UPDATE sales SET notes='test' WHERE id='doc-order' RETURNING instance_id, write_version",
              );
            const [first] = await update();
            const [second] = await update();
            expect(first.instance_id).toBeTruthy();
            expect(second.instance_id).toBe(first.instance_id);
            expect(second.write_version).not.toBe(first.write_version);
          };
          await client.query(`
            INSERT INTO suppliers(id,name,supplier_code,contacts,notes)
            VALUES ('legacy-s','Original','LEG','[{"fullName":"Jane"}]','keep')
          `);
          await client.query(`
            INSERT INTO supplier_sales(id,supplier_id,supplier_name,status,discount)
            VALUES ('legacy-order','legacy-s','Original','sent',10);
            INSERT INTO supplier_invoices(id,linked_sale_id,supplier_id,supplier_name,issue_date,due_date,status,total,subtotal,amount_paid)
            VALUES ('legacy-inv','legacy-order','legacy-s','Original',CURRENT_DATE,CURRENT_DATE,'sent',100,100,30);
            INSERT INTO supplier_invoice_items(id,invoice_id,description,unit_price)
            VALUES ('z','legacy-inv','Last',40),('a','legacy-inv','First',60);
          `);
          const supplier = () => rows("SELECT * FROM suppliers WHERE id='legacy-s'");
          const [original] = await supplier();
          const upgradedSupplier = { ...original, pec: null, iban: null, website: null };
          if (version !== 'v0.14.0') {
            await client.query(
              "INSERT INTO roles(id,name) VALUES ('custom','Custom'); INSERT INTO role_permissions(role_id,permission) VALUES ('custom','crm.suppliers_all.view'),('custom','inventory.assets.view'),('custom','inventory.assets.history')",
            );
            const permissions = () =>
              rows("SELECT * FROM role_permissions WHERE role_id='custom' ORDER BY permission");
            const before = await permissions();
            const table = new Map([
              [18, 'users'],
              [19, 'users'],
              [20, 'sales'],
              [21, 'time_entries'],
              [22, 'invoice_items'],
              [23, 'supplier_invoice_items'],
              [24, 'settings'],
            ]).get(baseline.length);
            if (table) {
              await client.query(`BEGIN; LOCK TABLE ${table} IN ACCESS EXCLUSIVE MODE`);
              try {
                start(candidate, true);
              } finally {
                await client.query('ROLLBACK');
              }
              expect(await ledger()).toEqual(baseline);
              start(candidate);
              await client.query(`INSERT INTO mutation_receipts(user_id,key,fingerprint,expires_at)
                VALUES ('u1',gen_random_uuid(),'fixture',now()+interval '24 hours')`);
              start(candidate);
              await checkPreferencesAndFlag();
              expect(await rows('SELECT fingerprint FROM mutation_receipts')).toEqual([
                { fingerprint: 'fixture' },
              ]);
              expect(await supplier()).toEqual([original]);
              expect(await permissions()).toEqual(before);
              expect((await ledger()).map((r) => r.hash)).toEqual(
                readMigrations().map((m) => m.hash),
              );
              await checkDocuments();
              return;
            }
            if (baseline.length === 17) {
              await client.query(`
                INSERT INTO users(id,name,username,role,avatar_initials)
                  VALUES ('member','Owner','owner','custom','O'), ('reader','Reader','reader','user','R');
                INSERT INTO user_roles(user_id,role_id) VALUES ('member','custom');
                INSERT INTO saved_views(id,owner_id,kind,scope_key,name,config)
                  VALUES ('v','member','table','clients.directory','Existing','{"hiddenColIds":["phone"]}');
                INSERT INTO saved_view_shares(view_id,user_id,permission) VALUES ('v','reader','read');
              `);
              const views = () =>
                rows(
                  'SELECT * FROM saved_views JOIN saved_view_shares ON saved_views.id = view_id',
                );
              const saved = await views();
              const effective = await grants();
              await client.query('BEGIN; LOCK TABLE saved_views IN ACCESS EXCLUSIVE MODE');
              try {
                start(candidate, true);
              } finally {
                await client.query('ROLLBACK');
              }
              expect(await ledger()).toEqual(baseline);
              start(candidate);
              expect(await rows('SELECT * FROM table_view_defaults')).toEqual([]);
              await client.query(
                "INSERT INTO table_view_defaults VALUES ('reader','clients.directory','v')",
              );
              start(candidate);
              expect(await rows('SELECT * FROM table_view_defaults')).toEqual([
                { user_id: 'reader', scope_key: 'clients.directory', view_id: 'v' },
              ]);
              await checkPreferencesAndFlag();
              expect(await views()).toEqual(saved);
              expect(await permissions()).toEqual(before);
              expect(await grants()).toEqual(effective);
              expect(await supplier()).toEqual([original]);
              expect((await ledger()).map((r) => r.hash)).toEqual(
                readMigrations().map((m) => m.hash),
              );
              await checkDocuments();
              return;
            }
            await client.query(`
              INSERT INTO internal_assets(id,code,type,placement,effective_on)
                VALUES ('live','PC-42','pc','personal','2021-01-01');
              INSERT INTO clients(id,name) VALUES ('c','Client');
              INSERT INTO quotes(id,client_id,client_name,expiration_date,communication_channel_id)
                VALUES ('q','c','Client',CURRENT_DATE,'qcc_email');
              INSERT INTO quote_items(id,quote_id,product_name,position) VALUES ('qi','q','Existing',7);
              INSERT INTO customer_offers(id,linked_quote_id,client_id,client_name,expiration_date)
                VALUES ('o','q','c','Client',CURRENT_DATE);
              INSERT INTO sales(id,linked_offer_id,client_id,client_name) VALUES ('s','o','c','Client');
              INSERT INTO customer_offer_items(id,offer_id,product_name,unit_price)
                VALUES ('a','o','Same',100),('b','o','Same',125);
              INSERT INTO sale_items(id,sale_id,product_name,unit_price)
                VALUES ('a','s','Same',100),('b','s','Same',125);
            `);
            const lines = (table: string) =>
              rows(
                `SELECT id, unit_price::float AS price, position FROM ${table} ORDER BY position,created_at,id`,
              );
            const inventory = () =>
              rows(`SELECT to_jsonb(a) AS asset, to_jsonb(h) AS movement
              FROM internal_assets a JOIN asset_history h ON h.asset_id=a.id WHERE a.id='live'`);
            const existing = await inventory();
            expect(existing).toHaveLength(1);
            const details = {
              pec: 'legal@example.test',
              iban: 'IT60X0542811101000000123456',
              website: 'https://supplier.example.test',
            };
            const tables = ['customer_offer_items', 'sale_items'];
            const writeDetails = async () => {
              await client.query(
                "UPDATE suppliers SET pec=$1,iban=$2,website=$3 WHERE id='legacy-s'",
                [details.pec, details.iban, details.website],
              );
              for (const table of tables)
                await client.query(`UPDATE ${table} SET position=1 WHERE id='a'`);
            };
            const verifyDetails = async () => {
              expect(await supplier()).toEqual([{ ...original, ...details }]);
              for (const table of tables)
                expect(await lines(table)).toEqual([
                  { id: 'b', price: 125, position: 0 },
                  { id: 'a', price: 100, position: 1 },
                ]);
            };
            // The last pre-archive main already has supplier fields and ordered lines.
            const ordered = baseline.length === 16;
            if (ordered) {
              await writeDetails();
              await client.query('CREATE INDEX idx_asset_archive_event ON internal_assets(code)');
              try {
                start(candidate, true);
              } finally {
                await client.query('DROP INDEX idx_asset_archive_event');
              }
              expect(await ledger()).toEqual(baseline);
              await verifyDetails();
            } else {
              await client.query('BEGIN; LOCK TABLE suppliers, sale_items IN ACCESS SHARE MODE');
              try {
                start(candidate, true);
              } finally {
                await client.query('ROLLBACK');
              }
              expect(await supplier()).toEqual([original]);
            }
            expect(await rows("SELECT to_regclass('asset_archive') AS name")).toEqual([
              { name: null },
            ]);
            expect(await inventory()).toEqual(existing);
            start(candidate);
            if (!ordered) {
              expect(await supplier()).toEqual([upgradedSupplier]);
              for (const table of tables)
                expect(await lines(table)).toEqual([
                  { id: 'a', price: 100, position: 0 },
                  { id: 'b', price: 125, position: 0 },
                ]);
              await writeDetails();
            }
            await verifyDetails();
            expect(await inventory()).toEqual(existing);
            const migrated = await ledger();
            expect(migrated.map((r) => r.hash)).toEqual(readMigrations().map((m) => m.hash));
            await client.query(
              "INSERT INTO asset_archive(id,batch_id,actor_id,code,employee) VALUES ('event','import','u1','PC-42','Former Employee')",
            );
            start(candidate);
            await verifyDetails();
            expect(await inventory()).toEqual(existing);
            expect(
              await rows('SELECT code,employee,effective_on,returned_on FROM asset_archive'),
            ).toEqual([
              { code: 'PC-42', employee: 'Former Employee', effective_on: null, returned_on: null },
            ]);
            expect(await rows("SELECT position FROM quote_items WHERE id='qi'")).toEqual([
              { position: 7 },
            ]);
            expect(await permissions()).toEqual(before);
            expect(await ledger()).toEqual(migrated);
            await checkDocuments();
            return;
          }
          expect(baseline).toEqual([
            {
              hash: '3cdcacc62966335e918372f51a76994e08ad4a1541df6ed46b2ca68daeebc0a7',
              created_at: '1797362013905',
            },
          ]);
          await client.query(`
            INSERT INTO roles(id,name) VALUES ('custom','Custom');
            INSERT INTO role_permissions(role_id,permission) VALUES ('custom','crm.clients.view');
            INSERT INTO users(id,name,username,role,avatar_initials) VALUES ('member','Member','member','custom','M');
            INSERT INTO user_roles(user_id,role_id) VALUES ('member','user'),('member','custom');
            INSERT INTO clients(id,name,is_disabled) VALUES ('legacy','Città',true);
            INSERT INTO projects(id,name,client_id,revenue) VALUES ('p','Project','legacy',1234.56);
            INSERT INTO inventory_options(id,kind,name,active) VALUES ('shared','type','Tablet',false);
            INSERT INTO internal_assets(id,code,type,placement,effective_on) VALUES
              ('a','P','shared','personal',CURRENT_DATE),('b','I','shared','internal',CURRENT_DATE);
          `);
          const before = await grants();
          expect(before).toContainEqual({
            role: 'custom',
            role_id: 'custom',
            permission: 'crm.clients.view',
          });
          const history = () => rows('SELECT * FROM asset_history ORDER BY asset_id,version');
          const movements = await history();

          // CREATE INDEX CONCURRENTLY commits the index shell before waiting for writers.
          await client.query('BEGIN; LOCK TABLE internal_assets IN ROW EXCLUSIVE MODE');
          try {
            start(candidate, true);
          } finally {
            await client.query('ROLLBACK');
          }
          expect(await ledger()).toEqual(baseline);
          expect(await index()).toEqual([{ indisvalid: false, indisready: false }]);
          start(candidate);
          expect(await index()).toEqual([{ indisvalid: true, indisready: true }]);
          expect(await supplier()).toEqual([upgradedSupplier]);
          const upgraded = await assets();
          expect(upgraded).toEqual([
            {
              id: 'a',
              type: 'shared',
              version: 1,
              scope: 'personal',
              name: 'Tablet',
              active: false,
            },
            {
              id: 'b',
              type: expect.stringMatching(/^opt_/),
              version: 2,
              scope: 'internal',
              name: 'Tablet',
              active: false,
            },
          ]);
          const expanded = await grants();
          expect(expanded).toEqual(expect.arrayContaining(before));
          const custom = expanded.filter((row) => row.role_id === 'custom');
          expect(custom.map((row) => row.permission)).toEqual([
            'access.mcp.bulk',
            'access.mcp.issue',
            'access.mcp.view',
            'access.mcp.write',
            'access.personal.renew',
            'access.tables.export',
            'access.views.create',
            'access.views.delete',
            'access.views.share',
            'access.views.update',
            'crm.clients.view',
          ]);
          start(candidate);
          await checkPreferencesAndFlag();
          expect(await assets()).toEqual(upgraded);
          expect(await history()).toEqual(movements);
          expect(await grants()).toEqual(expanded);
          expect(
            await rows(`SELECT c.name,c.is_disabled,c.classification_id,p.revenue
              FROM clients c JOIN projects p ON p.client_id=c.id WHERE p.id='p'`),
          ).toEqual([
            { name: 'Città', is_disabled: true, classification_id: 'lead', revenue: '1234.56' },
          ]);
          await checkDocuments();
          // Verify the live directory index, including accent handling under LC_CTYPE=C.
          const label = encoding === 'UTF8' ? 'Café' : 'Cafe';
          await client.query("INSERT INTO client_classifications(id,name) VALUES ('a',$1)", [
            label,
          ]);
          await expect(
            client.query("INSERT INTO client_classifications(id,name) VALUES ('b',$1)", [
              label.toUpperCase(),
            ]),
          ).rejects.toMatchObject({
            code: '23505',
            constraint: 'idx_client_classifications_name',
          });
          expect(await ledger()).toEqual(
            readMigrations().map(({ hash, folderMillis }) => ({
              hash,
              created_at: String(folderMillis),
            })),
          );
        } finally {
          await client.end();
          await admin.query('DROP DATABASE ' + database);
        }
      } finally {
        await admin.end();
      }
    },
    130_000,
  );
}
