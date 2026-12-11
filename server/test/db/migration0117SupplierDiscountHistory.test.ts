import { describe, expect, test } from 'bun:test';

const readMigration = async () =>
  Bun.file(
    new URL('../../db/migrations/0117_preserve_supplier_cost_precision.sql', import.meta.url),
  ).text();

const readSeed = async () => Bun.file(new URL('../../db/seed.sql', import.meta.url)).text();

describe('migration 0117 supplier discount history', () => {
  test('adds a legacy-safe calculation marker to supplier document lines', async () => {
    const sql = await readMigration();

    for (const table of ['supplier_invoice_items', 'supplier_sale_items']) {
      expect(sql).toContain(
        `ALTER TABLE "${table}" ADD COLUMN "legacy_discount_rounding" boolean DEFAULT true NOT NULL`,
      );
    }
  });

  test('marks discounted legacy rows without overwriting gross price or discount', async () => {
    const sql = await readMigration();

    expect(sql).not.toContain('SET "legacy_discount_rounding" = true');
    expect(sql).not.toContain('UPDATE "supplier_invoice_items"\nSET "unit_price"');
    expect(sql).not.toContain('UPDATE "supplier_sale_items"\nSET "unit_price"');
    expect(sql).not.toContain('UPDATE "supplier_invoice_items"\nSET "discount"');
    expect(sql).not.toContain('UPDATE "supplier_sale_items"\nSET "discount"');
  });

  test('marks historical order snapshots without changing their pricing fields', async () => {
    const sql = await readMigration();

    expect(sql).toContain('UPDATE "supplier_order_versions"');
    expect(sql).toContain("jsonb_build_object('legacyDiscountRounding', true)");
    expect(sql).toContain('ORDER BY ordinality');
    expect(sql).toContain("item -> 'legacyDiscountRounding' IS DISTINCT FROM 'true'::jsonb");
    expect(sql).not.toContain("jsonb_build_object('unitPrice'");
    expect(sql).not.toContain("'discount', 0");
  });

  test('keeps newly seeded supplier documents on precise calculation semantics', async () => {
    const seedSql = await readSeed();

    expect(seedSql.match(/legacy_discount_rounding/g)?.length).toBeGreaterThanOrEqual(4);
    expect(seedSql).toMatch(/v\.discount,\r?\n\s+false,\r?\n\s+v\.note/);
    expect(seedSql).toContain('960.00, 0.00, false, 2)');
  });
});
