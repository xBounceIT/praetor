import { describe, expect, test } from 'bun:test';
import {
  expectSourceContainsAll,
  expectSourceOmitsAll,
  readComponentSource,
} from '../modalStylingTestUtils';

describe('sales modal styling', () => {
  test.each([
    ['client quotes', 'sales/ClientQuotesView.tsx', 'client-quote-notes'],
    ['client offers', 'sales/ClientOffersView.tsx', 'client-offer-notes'],
    ['supplier quotes', 'sales/SupplierQuotesView.tsx', 'supplier-quote-notes'],
  ])(
    '%s notes section header matches other modal section headers',
    async (_name, path, notesId) => {
      const source = await readComponentSource(path);

      expectSourceContainsAll(source, [
        '<h4 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-primary">',
        `<FieldLabel htmlFor="${notesId}" className="sr-only">`,
        `id="${notesId}"`,
        "description={t('sales:fieldInfo.notes'",
      ]);
    },
  );

  test.each([
    [
      'client quotes',
      'sales/ClientQuotesView.tsx',
      "useDocumentCodePreview('client_quote'",
      'clientQuoteCodePreview ??',
    ],
    [
      'client offers',
      'sales/ClientOffersView.tsx',
      "useDocumentCodePreview('client_offer'",
      'clientOfferCodePreview ??',
    ],
    [
      'supplier quotes',
      'sales/SupplierQuotesView.tsx',
      "useDocumentCodePreview('supplier_quote'",
      'supplierQuoteCodePreview ??',
    ],
  ])(
    '%s code field shows the next document-code preview when blank',
    async (_name, path, hookSnippet, placeholderSnippet) => {
      const source = await readComponentSource(path);

      expectSourceContainsAll(source, [
        hookSnippet,
        placeholderSnippet,
        'autoCodePreviewDescription',
      ]);
    },
  );

  test.each([
    [
      'client quotes',
      'sales/ClientQuotesView.tsx',
      'sales.clientQuotes.items',
      '<PackageLines<QuoteItem>',
      '<ClientQuoteSectionHeading label=',
      'onClick={addProductRow}',
    ],
    [
      'client offers',
      'sales/ClientOffersView.tsx',
      'sales.clientOffers.items',
      '<PackageLines<ClientOfferItem>',
      '<ClientOfferSectionHeading',
      'onClick={addItem}',
    ],
  ])(
    '%s item editor uses the shared StandardTable layout',
    async (_name, path, persistenceKey, tableMarker, sectionMarker, addActionMarker) => {
      const source = await readComponentSource(path);

      expectSourceContainsAll(source, [
        tableMarker,
        sectionMarker,
        addActionMarker,
        `persistenceKey="${persistenceKey}"`,
        'allowColumnHiding={false}',
        'defaultRowsPerPage={5}',
        'minBodyRows={0}',
        'tableContainerClassName="overflow-x-auto"',
        "id: 'actions'",
        'renderProductLineActions(controller, line,',
        'controller.setProductRowToDelete(getIndex(row))',
      ]);
      expectSourceOmitsAll(source, [
        'className="hidden lg:flex gap-2 items-center pt-5"',
        'className="flex-1 min-w-0 grid grid-cols-17 gap-2 items-center"',
        'floating',
        'showColumnSettings={false}',
      ]);
      expect((source.match(/max-w-\[5rem\] flex-none/g) ?? []).length).toBeGreaterThanOrEqual(3);
      expect((source.match(/outline-none text-right/g) ?? []).length).toBeGreaterThanOrEqual(5);
      expect(
        (source.match(/minWidth: LINE_ITEM_UNIT_COLUMN_MIN_WIDTH/g) ?? []).length,
      ).toBeGreaterThanOrEqual(2);
      expect((source.match(/placeholder="0,00"/g) ?? []).length).toBeGreaterThanOrEqual(4);
      expect(source).toContain('placeholder="0"');
      expect(source).toContain('quantity: Number.NaN');
      expect(source).toContain('getDurationInputValue(item)');
      expect(source).toContain('value={item.discount}');
      expect(source).toContain('minWidth: 244');
      expectSourceOmitsAll(source, ['outline-none text-center']);
      expectSourceOmitsAll(source, ['grid grid-cols-17 gap-2 items-center pt-5']);
    },
  );

  test('product line shortcuts require their respective view permissions', async () => {
    const actions = await readComponentSource('sales/renderProductLineActions.tsx');
    expect(actions).toMatch(
      /canViewSupplierQuotes && \(\s*<QuickViewLinkButton\s+href=\{line\.supplierQuoteHref\}/,
    );
    expect(actions).toMatch(
      /canViewInternalListing && \(\s*<QuickViewLinkButton\s+href=\{line\.productHref\}/,
    );
  });

  test('supplier quote items restore the section heading and lock column visibility', async () => {
    const source = await readComponentSource('sales/SupplierQuotesView.tsx');

    expectSourceContainsAll(source, [
      '<SupplierQuoteSectionTitle>',
      '<StandardTable<SupplierQuoteItem>',
      'persistenceKey="sales.supplierQuotes.items"',
      'allowColumnHiding={false}',
      '<Button type="button" size="sm" onClick={controller.addItem}>',
      'className="flex min-w-[150px] items-center justify-end gap-1"',
      'max-w-[5rem] text-right',
      'minWidth: 244',
      'quantity: Number.NaN',
      'discountPercent: Number.NaN',
      'getDurationInputValue(item)',
      "defaultValue: 'List Price'",
    ]);
    expect(
      (source.match(/minWidth: LINE_ITEM_UNIT_COLUMN_MIN_WIDTH/g) ?? []).length,
    ).toBeGreaterThanOrEqual(2);
    expectSourceOmitsAll(source, ['showColumnSettings={false}']);
  });
});
