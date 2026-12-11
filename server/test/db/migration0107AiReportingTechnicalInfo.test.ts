import { describe, expect, test } from 'bun:test';
import { readMigrationFile } from '../helpers/schemaFiles.ts';

const MIGRATION = readMigrationFile('0107_add_ai_reporting_technical_info.sql');

describe('migration 0107: adds AI Reporting technical metadata', () => {
  test('adds nullable metadata columns without rewriting historical messages', () => {
    expect(MIGRATION).toContain('ADD COLUMN "ai_provider" varchar(20)');
    expect(MIGRATION).toContain('ADD COLUMN "ai_model_id" varchar(255)');
    expect(MIGRATION).toContain('ADD COLUMN "context_tokens_used" integer');
    expect(MIGRATION).toContain('ADD COLUMN "context_window_tokens" integer');
    expect(MIGRATION).not.toContain('NOT NULL');
    expect(MIGRATION).not.toContain('UPDATE "report_chat_messages"');
  });
});
