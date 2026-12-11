import { describe, expect, test } from 'bun:test';

const readMigration = async () =>
  Bun.file(new URL('../../db/migrations/0098_add_supplier_contacts.sql', import.meta.url)).text();

describe('migration 0098 add supplier contacts', () => {
  test('adds the JSONB contacts array and backfills named legacy contacts', async () => {
    const sql = await readMigration();

    expect(sql).toContain(`ADD COLUMN "contacts" jsonb DEFAULT '[]'::jsonb`);
    expect(sql).toContain(`'fullName', BTRIM("contact_name")`);
    expect(sql).toContain(`'email', NULLIF(BTRIM("email"), '')`);
    expect(sql).toContain(`'phone', NULLIF(BTRIM("phone"), '')`);
    expect(sql).toContain(`NULLIF(BTRIM("contact_name"), '') IS NOT NULL`);
    expect(sql).not.toContain(`'fullName', BTRIM("name")`);
  });
});
