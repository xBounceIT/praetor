import { describe, expect, test } from 'bun:test';
import { readMigrationFile, readSchemaFile } from '../helpers/schemaFiles.ts';

const MIGRATION = readMigrationFile('0128_enforce_quote_communication_channel_name_uniqueness.sql');
const SCHEMA = readSchemaFile('quoteCommunicationChannels.ts');

describe('migration 0128 quote communication channel name uniqueness', () => {
  test('models the channel index as case-insensitive in the live schema', () => {
    expect(SCHEMA).toContain('quote_communication_channels_name_unique');
    expect(SCHEMA).toMatch(/sql`lower\(\$\{table\.name\}\)`/);
    expect(SCHEMA).not.toMatch(/\.notNull\(\)\.unique\(\)/);
  });

  test('serializes channel writes while replacing the case-sensitive unique constraint', () => {
    expect(MIGRATION).toContain(
      'LOCK TABLE "quote_communication_channels" IN SHARE ROW EXCLUSIVE MODE',
    );
    expect(MIGRATION).toContain(
      'DROP CONSTRAINT IF EXISTS "quote_communication_channels_name_unique"',
    );
    expect(MIGRATION).toContain(
      'CREATE UNIQUE INDEX "quote_communication_channels_name_unique" ON "quote_communication_channels" USING btree (lower("name"))',
    );
  });
});
