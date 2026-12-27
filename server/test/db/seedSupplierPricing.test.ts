import { describe, expect, test } from 'bun:test';

const readSeed = async () => Bun.file(new URL('../../db/seed.sql', import.meta.url)).text();

const getInsertSelectBlock = (sql: string, table: string) => {
  const match = sql.match(
    new RegExp(
      `INSERT INTO ${table}\\s*\\(([\\s\\S]*?)\\)\\s*SELECT([\\s\\S]*?)FROM\\s*\\([\\s\\S]*?\\) AS v\\(([^)]*)\\)`,
    ),
  );
  if (!match) throw new Error(`Could not parse INSERT ... SELECT block for ${table}`);
  return {
    insertColumns: match[1].split(',').map((column) => column.trim()),
    selectExpressions: match[2].split(',').map((expression) => expression.trim()),
    aliasColumns: new Set(match[3].split(',').map((column) => column.trim())),
  };
};

describe('demo supplier document pricing', () => {
  test('keeps canonical demo supplier-order units explicit', async () => {
    const sql = await readSeed();
    const supplierSaleItems = getInsertSelectBlock(sql, 'supplier_sale_items');

    expect(supplierSaleItems.insertColumns).toContain('unit_type');
    expect(supplierSaleItems.selectExpressions).toContain('v.unit_type');
    expect(supplierSaleItems.aliasColumns).toContain('unit_type');
    expect(supplierSaleItems.selectExpressions).toHaveLength(
      supplierSaleItems.insertColumns.length,
    );
    expect(sql).toContain("'dm_ssi_01', pg_temp.demo_document_code('supplier_order', 1)");
    expect(sql).toContain("4.00, 'unit', 960.00");
    expect(sql).toContain('unit_type = EXCLUDED.unit_type');
  });

  test('every seeded supplier line v.* reference exists in its VALUES alias', async () => {
    const sql = await readSeed();

    for (const table of ['supplier_quote_items', 'supplier_sale_items']) {
      const block = getInsertSelectBlock(sql, table);
      const referencedAliases = block.selectExpressions
        .map((expression) => expression.match(/^v\.([a-z_]+)$/)?.[1])
        .filter((column): column is string => Boolean(column));

      expect(
        referencedAliases.filter((column) => !block.aliasColumns.has(column)),
        `${table} SELECT references undeclared v.* aliases`,
      ).toEqual([]);
    }
  });

  test('keeps canonical demo supplier pricing inputs explicit', async () => {
    const seed = await readSeed();
    const block = seed.slice(
      seed.indexOf('INSERT INTO supplier_quote_items'),
      seed.indexOf('-- #779 fully derived supplier-quote statuses'),
    );

    expect(block).toContain('list_price');
    expect(block).toContain('discount_percent');
    expect(block).toContain('list_price = EXCLUDED.list_price');
    expect(block).toContain('discount_percent = EXCLUDED.discount_percent');
    expect(block).toContain('8.00, 1200.00, 20.00, 960.000000');
  });

  test('keeps newly seeded supplier documents on precise calculation semantics', async () => {
    const seedSql = await readSeed();

    expect(seedSql.match(/legacy_discount_rounding/g)?.length).toBeGreaterThanOrEqual(4);
    expect(seedSql).toMatch(/v\.discount,\r?\n\s+false,\r?\n\s+v\.note/);
    expect(seedSql).toContain('960.00, 0.00, false, 2, 0)');
  });
});
