import { describe, expect, test } from 'bun:test';
import { readMigrationFile, readSchemaFile } from '../helpers/schemaFiles.ts';

const MIGRATION = readMigrationFile('0125_enforce_supplier_code_uniqueness.sql');
const SCHEMA = readSchemaFile('suppliers.ts');

describe('migration 0125 supplier code uniqueness', () => {
  test('models the supplier-code index as case-insensitive in the live schema', () => {
    expect(SCHEMA).toContain('idx_suppliers_supplier_code_unique');
    expect(SCHEMA).toMatch(/sql`LOWER\(\$\{table\.supplierCode\}\)`/);
  });

  test('serializes supplier writes while backfilling and creating the unique index', () => {
    expect(MIGRATION).toContain('LOCK TABLE "suppliers" IN SHARE ROW EXCLUSIVE MODE');
    expect(MIGRATION).toContain(
      'CREATE UNIQUE INDEX "idx_suppliers_supplier_code_unique" ON "suppliers" USING btree (LOWER("supplier_code"))',
    );
  });
});
