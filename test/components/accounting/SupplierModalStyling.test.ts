import { describe, test } from 'bun:test';
import {
  expectSourceContainsAll,
  expectSourceOmitsAll,
  readComponentSource,
} from '../modalStylingTestUtils';

describe('supplier accounting modal styling', () => {
  test.each([
    ['supplier order', 'accounting/SupplierOrdersView.tsx', 'supplier-order-notes'],
    ['supplier invoice', 'accounting/SupplierInvoicesView.tsx', 'supplier-invoice-notes'],
  ])(
    '%s notes section header matches other modal section headers',
    async (_name, path, notesId) => {
      const source = await readComponentSource(path);

      expectSourceContainsAll(source, [
        '<h4 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-primary">',
        '<span className="size-1.5 rounded-full bg-primary"></span>',
        `<FieldLabel htmlFor="${notesId}" className="sr-only">`,
        `id="${notesId}"`,
      ]);
    },
  );

  test('supplier invoice item rows render unit, currency, and percentage beside inputs instead of headers', async () => {
    const source = await readComponentSource('accounting/SupplierInvoicesView.tsx');

    expectSourceContainsAll(source, [
      "{controller.t('crm:internalListing.salePrice')}",
      '<span className="shrink-0 text-xs font-medium text-muted-foreground">/</span>',
      "{controller.t('accounting:clientsInvoices.unit')}",
      '{controller.currency}',
      '<span className="shrink-0 text-xs font-medium text-muted-foreground">%</span>',
    ]);
    expectSourceOmitsAll(source, [
      "{t('crm:internalListing.salePrice')} ({currency})",
      "{controller.t('crm:internalListing.salePrice')} ({controller.currency})",
    ]);
  });
});
