import { describe, expect, test } from 'bun:test';
import { readMigrationFile } from '../helpers/schemaFiles.ts';

const MIGRATION = readMigrationFile('0109_add_local_ai_provider.sql');

describe('migration 0109: adds local AI reporting provider', () => {
  test('adds nullable local endpoint fields without rewriting existing settings', () => {
    expect(MIGRATION).toContain('ADD COLUMN "local_api_key" varchar(255)');
    expect(MIGRATION).toContain('ADD COLUMN "local_base_url" varchar(2048)');
    expect(MIGRATION).toContain('ADD COLUMN "local_model_id" varchar(255)');
    expect(MIGRATION).not.toMatch(/local_(api_key|base_url|model_id)"[^;]*NOT NULL/i);
    expect(MIGRATION).not.toContain('UPDATE "general_settings"');
    expect(MIGRATION).not.toContain('DELETE FROM "general_settings"');
  });

  test('expands the provider constraint without changing existing provider values', () => {
    expect(MIGRATION).toContain('DROP CONSTRAINT "general_settings_ai_provider_check"');
    expect(MIGRATION).toContain(
      "\"ai_provider\" IN ('gemini', 'openrouter', 'anthropic', 'openai', 'local')",
    );
  });
});
