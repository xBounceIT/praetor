import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getTableColumns } from 'drizzle-orm';
import { COMPATIBILITY_DEFAULT_CLIENTS, DEMO_ASSET_SCOPES } from '../../db/demoSeedManifest.ts';
import { sales, invoices, timeEntries } from '../../db/schema/index.ts';
import {
  internalAssets,
  internalSubscriptions,
  inventoryOptions,
} from '../../db/schema/inventory.ts';
import { projects } from '../../db/schema/projects.ts';
import { users } from '../../db/schema/users.ts';
import { parseInsertValuesBlocks } from './seedSqlParsing.ts';

// Drift guard between server/db/seed.sql and the projects schema. The demo seed refresh
// (db/demoSeed.ts) applies seed.sql verbatim at startup, so any column the seed names that no
// longer exists on the projects table aborts the whole refresh and the server boot. PR #742
// dropped projects.color and updated demoSeed.ts but not seed.sql, crashing startup with
// `column "color" of relation "projects" does not exist`. This test ties every projects column
// referenced in seed.sql back to the live Drizzle schema so the two cannot silently drift again.

const SERVER_ROOT = join(import.meta.dirname, '..', '..');
const SEED_SQL = readFileSync(join(SERVER_ROOT, 'db', 'seed.sql'), 'utf-8');

const schemaColumns = new Set(
  Object.values(getTableColumns(projects)).map((column) => column.name),
);

// parseInsertValuesBlocks keys each parsed row by its column name, so the union of keys across
// every `INSERT INTO projects (...)` block (the compatibility defaults and the dm_* demo
// dataset) is exactly the set of projects columns the seed references. The ON CONFLICT
// `col = EXCLUDED.col` targets need no separate check: EXCLUDED.col is only valid when col is
// already in the insert column list, which this set covers.
const seededRows = parseInsertValuesBlocks(SEED_SQL, 'projects');
const referencedColumns = new Set(seededRows.flatMap((row) => Object.keys(row)));
const seededUserRows = parseInsertValuesBlocks(SEED_SQL, 'users');
const userSchemaColumns = new Set(
  Object.values(getTableColumns(users)).map((column) => column.name),
);

describe('seed.sql projects inserts stay in sync with the projects schema', () => {
  test('parses the projects INSERT rows from seed.sql', () => {
    // Guards against a vacuous pass if the seed format changes and parsing yields nothing.
    expect(seededRows.length).toBeGreaterThanOrEqual(2);
  });

  test('every referenced column exists on the projects table', () => {
    const unknown = [...referencedColumns].filter((column) => !schemaColumns.has(column));
    expect(unknown).toEqual([]);
  });
});

describe('seed.sql user inserts stay in sync with the users schema', () => {
  test('seeds fresh users with an unclaimed first-login marker', () => {
    expect(seededUserRows.length).toBeGreaterThan(0);
    expect(seededUserRows.every((row) => !('password_hash' in row))).toBe(true);
  });

  test('every referenced user column exists on the users table', () => {
    const referencedUserColumns = new Set(seededUserRows.flatMap((row) => Object.keys(row)));
    const unknown = [...referencedUserColumns].filter((column) => !userSchemaColumns.has(column));
    expect(unknown).toEqual([]);
  });
});

for (const [table, definition] of Object.entries({
  inventory_options: inventoryOptions,
  internal_assets: internalAssets,
  internal_subscriptions: internalSubscriptions,
})) {
  test(`demo ${table} columns match the inventory schema`, () => {
    const columns = new Set(Object.values(getTableColumns(definition)).map((c) => c.name));
    const rows = parseInsertValuesBlocks(SEED_SQL, table);
    expect(rows.length).toBeGreaterThan(0);
    expect(
      rows.flatMap((row) => Object.keys(row)).filter((column) => !columns.has(column)),
    ).toEqual([]);
  });
}

test('demo assets use type lookups in the corresponding register', () => {
  const rows = parseInsertValuesBlocks(SEED_SQL, 'internal_assets');
  expect(Object.fromEntries(rows.map((row) => [row.id, row.placement]))).toEqual(DEMO_ASSET_SCOPES);
  for (const row of rows) expect(row.type).toContain("scope = '" + row.placement + "'");
});

test('demo compatibility clients use the stable classification default', () => {
  const rows = parseInsertValuesBlocks(SEED_SQL, 'clients');
  for (const client of COMPATIBILITY_DEFAULT_CLIENTS) {
    expect(rows.find((row) => row.id === client.id)?.classification_id).toBe(
      client.classificationId,
    );
  }
});

test('customer demo documents rely on fresh DB-generated identities and versions', () => {
  for (const [name, table] of [
    ['sales', sales],
    ['invoices', invoices],
  ] as const) {
    const rows = parseInsertValuesBlocks(SEED_SQL, name);
    expect(rows.length).toBeGreaterThan(0);
    for (const column of [table.instanceId, table.writeVersion]) {
      expect(column.hasDefault).toBe(true);
      expect(rows.some((row) => Object.hasOwn(row, column.name))).toBe(false);
    }
  }
});

test('seeded time entries start without user corrections', () => {
  expect(timeEntries.manuallyEdited.default).toBe(false);
  expect(SEED_SQL).not.toMatch(/INSERT INTO time_entries\s*\([^)]*manually_edited/i);
});
