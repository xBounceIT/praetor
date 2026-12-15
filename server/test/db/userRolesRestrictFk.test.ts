import { describe, expect, test } from 'bun:test';
import { readSchemaFile } from '../helpers/schemaFiles.ts';

const SCHEMA = readSchemaFile('userRoles.ts');

describe('secondary assignments restrict role deletion', () => {
  test("userRoles.ts declares roleId FK with onDelete: 'restrict'", () => {
    expect(SCHEMA).toMatch(
      /roleId:[\s\S]*?\.references\(\(\) => roles\.id,\s*\{\s*onDelete:\s*'restrict'\s*\}\)/,
    );
    expect(SCHEMA).not.toMatch(
      /roleId:[\s\S]*?\.references\(\(\) => roles\.id,\s*\{\s*onDelete:\s*'cascade'/,
    );
  });
});
