import { describe, expect, test } from 'bun:test';
import { readSchemaFile } from '../helpers/schemaFiles.ts';

describe('schema sources still declare the CHECK constraints (guards against accidental removal)', () => {
  test('schema/timeEntries.ts declares time_entries_duration_max_check', () => {
    const src = readSchemaFile('timeEntries.ts');
    // Anchor the bound assertion to the constraint name so it can't be satisfied by a
    // `>= 0` clause on an unrelated column (e.g. `hourlyCost`) plus a stray `<= 24`.
    expect(src).toMatch(/time_entries_duration_max_check[\s\S]{0,200}>=\s*0[\s\S]{0,80}<=\s*24/);
  });

  test('schema/tasks.ts declares tasks_recurrence_duration_max_check', () => {
    const src = readSchemaFile('tasks.ts');
    expect(src).toMatch(
      /tasks_recurrence_duration_max_check[\s\S]{0,300}recurrenceDuration[\s\S]{0,120}<=\s*24/,
    );
  });
});
