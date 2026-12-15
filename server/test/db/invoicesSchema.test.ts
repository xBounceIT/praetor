import { describe, expect, test } from 'bun:test';
import { readSchemaFile } from '../helpers/schemaFiles.ts';

const CLIENT_TABLES = [
  { schemaFile: 'invoices.ts', dbTable: 'invoices' },
  { schemaFile: 'customerOffers.ts', dbTable: 'customer_offers' },
  { schemaFile: 'quotes.ts', dbTable: 'quotes' },
  { schemaFile: 'sales.ts', dbTable: 'sales' },
];

const SUPPLIER_TABLES = [
  { schemaFile: 'supplierInvoices.ts', dbTable: 'supplier_invoices' },
  { schemaFile: 'supplierQuotes.ts', dbTable: 'supplier_quotes' },
  { schemaFile: 'supplierSales.ts', dbTable: 'supplier_sales' },
];

describe('financial documents restrict counterparty deletion', () => {
  test.each(CLIENT_TABLES)(
    "$schemaFile declares clientId FK with onDelete: 'restrict'",
    ({ schemaFile }) => {
      const content = readSchemaFile(schemaFile);
      // Pin the clientId .references(...) options block to onDelete: 'restrict'.
      const referencesPattern =
        /clientId:[\s\S]*?\.references\(\(\) => clients\.id,\s*\{\s*onDelete:\s*'restrict'\s*\}\)/;
      expect(content).toMatch(referencesPattern);
      // Negative: no `onDelete: 'cascade'` survives on the clientId column.
      expect(content).not.toMatch(
        /clientId:[\s\S]*?\.references\(\(\) => clients\.id,\s*\{\s*onDelete:\s*'cascade'/,
      );
    },
  );

  test.each(SUPPLIER_TABLES)(
    "$schemaFile declares supplierId FK with onDelete: 'restrict'",
    ({ schemaFile }) => {
      const content = readSchemaFile(schemaFile);
      const referencesPattern =
        /supplierId:[\s\S]*?\.references\(\(\) => suppliers\.id,\s*\{\s*onDelete:\s*'restrict'\s*\}\)/;
      expect(content).toMatch(referencesPattern);
      expect(content).not.toMatch(
        /supplierId:[\s\S]*?\.references\(\(\) => suppliers\.id,\s*\{\s*onDelete:\s*'cascade'/,
      );
    },
  );
});
