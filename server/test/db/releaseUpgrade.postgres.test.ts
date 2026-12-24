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
            INSERT INTO suppliers(id,name,supplier_code,contacts,notes)
            VALUES ('legacy-s','Original','LEG','[{"fullName":"Jane"}]','keep')
          `);
          const supplier = () => rows("SELECT * FROM suppliers WHERE id='legacy-s'");
          const [original] = await supplier();
          const upgradedSupplier = { ...original, pec: null, iban: null, website: null };
          if (version !== 'v0.14.0') {
            await client.query(
              "INSERT INTO roles(id,name) VALUES ('custom','Custom'); INSERT INTO role_permissions(role_id,permission) VALUES ('custom','crm.suppliers_all.view')",
            );
            const permissions = () => rows("SELECT * FROM role_permissions WHERE role_id='custom'");
            const before = await permissions();
            await client.query('BEGIN; LOCK TABLE suppliers IN ACCESS SHARE MODE');
            try {
              start(candidate, true);
            } finally {
              await client.query('ROLLBACK');
            }
            expect(await supplier()).toEqual([original]);
            start(candidate);
            expect(await supplier()).toEqual([upgradedSupplier]);
            const migrated = await ledger();
            await client.query("UPDATE suppliers SET pec='legal@example.test' WHERE id='legacy-s'");
            start(candidate);
            expect(await supplier()).toEqual([{ ...upgradedSupplier, pec: 'legal@example.test' }]);
            expect(await permissions()).toEqual(before);
            expect(await ledger()).toEqual(migrated);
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
          expect(await assets()).toEqual(upgraded);
          expect(await history()).toEqual(movements);
          expect(await grants()).toEqual(expanded);
          expect(
            await rows(`SELECT c.name,c.is_disabled,c.classification_id,p.revenue
              FROM clients c JOIN projects p ON p.client_id=c.id WHERE p.id='p'`),
          ).toEqual([
            { name: 'Città', is_disabled: true, classification_id: 'lead', revenue: '1234.56' },
          ]);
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
