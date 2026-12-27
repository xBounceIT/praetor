import { expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { db } from '../../db/drizzle.ts';
import { suppliers, supplierInvoices } from '../../db/schema/index.ts';
import * as invoices from '../../repositories/supplierInvoicesRepo.ts';
import { getPostgresTestConfig, skipPostgresTest } from '../helpers/postgresTestConfig.ts';

test.skipIf(skipPostgresTest('SUPPLIER_INVOICES_POSTGRES'))(
  'supplier invoice lines retain submitted order after insert, replacement and reload',
  async () => {
    getPostgresTestConfig();
    const id = crypto.randomUUID();
    const lines = ['z', 'a', 'm'].map((description) => ({
      id: id + description,
      description,
      quantity: 1,
      unitPrice: 1,
      productId: null,
      discount: 0,
      durationMonths: 1,
      durationUnit: 'months' as const,
    }));
    await db.insert(suppliers).values({ id, name: 'Synthetic' });
    try {
      await db.insert(supplierInvoices).values({
        id,
        supplierId: id,
        supplierName: 'Synthetic',
        issueDate: '2026-01-01',
        dueDate: '2026-01-01',
        total: '3',
        subtotal: '3',
      });
      await invoices.insertItems(id, lines);
      expect((await invoices.findItemsForInvoice(id)).map((line) => line.description)).toEqual([
        'z',
        'a',
        'm',
      ]);
      await invoices.replaceItems(id, lines.toReversed());
      const invoice = (await invoices.listAllWithItems()).find((invoice) => invoice.id === id);
      expect(invoice?.items.map((line) => line.description)).toEqual(['m', 'a', 'z']);
    } finally {
      await db.delete(supplierInvoices).where(eq(supplierInvoices.id, id));
      await db.delete(suppliers).where(eq(suppliers.id, id));
    }
  },
);
