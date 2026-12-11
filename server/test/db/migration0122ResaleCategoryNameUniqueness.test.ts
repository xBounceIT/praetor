import { describe, expect, test } from 'bun:test';
import { readMigrationFile, readSchemaFile } from '../helpers/schemaFiles.ts';

const MIGRATION = readMigrationFile('0122_enforce_resale_category_name_uniqueness.sql');
const SCHEMA = readSchemaFile('resales.ts');

describe('migration 0122 resale category name uniqueness', () => {
  test('models the category index as case-insensitive in the live schema', () => {
    expect(SCHEMA).toContain('idx_resale_categories_name_unique');
    expect(SCHEMA).toMatch(/sql`lower\(\$\{table\.name\}\)`/);
  });

  test('serializes category writes while replacing the case-sensitive index', () => {
    expect(MIGRATION).toContain('LOCK TABLE "resale_categories" IN SHARE ROW EXCLUSIVE MODE');
    expect(MIGRATION).toContain('DROP INDEX IF EXISTS "idx_resale_categories_name_unique"');
    expect(MIGRATION).toContain(
      'CREATE UNIQUE INDEX "idx_resale_categories_name_unique" ON "resale_categories" USING btree (lower("name"))',
    );
  });
});
