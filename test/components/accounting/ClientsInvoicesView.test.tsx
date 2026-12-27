import { afterEach, describe, expect, mock, spyOn, test } from 'bun:test';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { documentCodeTemplatesApi } from '../../../services/api/documentCodeTemplates';
import { viewsApi } from '../../../services/api/views';
import type { Client, Invoice, Product } from '../../../types';
import { installI18nMock } from '../../helpers/i18n';
import { LineDeleteConfirmStub } from '../../helpers/lineItemDeleteConfirm';
import { clearSpyStateAfterAll } from '../../helpers/mockCleanup';
import { renderWithActions } from '../../helpers/render';
const render = renderWithActions(
  'accounting.clients_invoices.payment',
  'accounting.clients_invoices.transition',
);
import { openRowDeleteButton, rowDeleteButtons } from '../../helpers/rowDeleteButtons';
import {
  expectSourceContainsAll,
  expectSourceOmitsAll,
  readComponentSource,
} from '../modalStylingTestUtils';

installI18nMock();
clearSpyStateAfterAll();
spyOn(viewsApi, 'list').mockResolvedValue([]);
spyOn(documentCodeTemplatesApi, 'preview').mockResolvedValue({
  moduleId: 'client_invoice',
  preview: 'INV-2026-001',
  year: 2026,
  sequence: 1,
});

// Other suites globally stub DeleteConfirmModal (Bun's mock.module is process-wide and
// last-write-wins), so pin the shared deterministic stub against this file's binding.
mock.module('../../../components/shared/DeleteConfirmModal', () => ({
  default: LineDeleteConfirmStub,
}));

const ClientsInvoicesView = (await import('../../../components/accounting/ClientsInvoicesView'))
  .default;

const clients: Client[] = [{ id: 'client-1', name: 'Helios Energy Services' }];

// Two invoices with the same canonical duration (24 months) but different units. The months line
// prices with multiplier 24, while the years line displays and prices with multiplier 2.
const buildInvoice = (id: string, durationUnit: 'months' | 'years'): Invoice => ({
  id,
  clientId: 'client-1',
  clientName: 'Helios Energy Services',
  issueDate: '2026-01-01',
  dueDate: '2026-02-01',
  status: 'draft',
  subtotal: 0,
  taxTotal: 0,
  total: 0,
  amountPaid: 0,
  notes: '',
  items: [
    {
      id: 'item-1',
      invoiceId: id,
      description: 'Consulting',
      // Keep the fixture hours-based while exercising the duration multiplier.
      unitOfMeasure: 'hours',
      // Quantity 3 (not 2) so the duration display value (2 for years) is unambiguous in the inputs.
      quantity: 3,
      unitPrice: 100,
      discount: 0,
      taxRate: 0,
      // Same canonical 24 months for both variants; only the display unit differs.
      durationMonths: 24,
      durationUnit,
    },
  ],
  createdAt: Date.UTC(2026, 0, 1),
  updatedAt: Date.UTC(2026, 0, 1),
});

const openEditModal = async (
  invoice: Invoice,
  onUpdateInvoice: () => Promise<Invoice | void> = () => Promise.resolve(),
) => {
  render(
    <ClientsInvoicesView
      invoices={[invoice]}
      clients={clients}
      products={[]}
      onAddInvoice={mock(() => {})}
      onUpdateInvoice={onUpdateInvoice}
      onDeleteInvoice={mock(() => {})}
      currency="EUR"
    />,
  );
  fireEvent.click(screen.getByText('Helios Energy Services').closest('tr') as HTMLElement);
  return screen.findByRole('dialog');
};

const hasInputWithValue = (dialog: HTMLElement, value: string) =>
  within(dialog)
    .getAllByRole('textbox')
    .some((el) => el instanceof HTMLInputElement && el.value === value);

describe('<ClientsInvoicesView /> duration unit (issue #757)', () => {
  afterEach(() => {
    document.body.style.overflow = '';
  });

  const MONTHS_TAXABLE_LINE_TOTAL = '7.200,00 EUR';
  const YEARS_TAXABLE_LINE_TOTAL = '600,00 EUR';

  test('a months item shows the duration as 24 (the raw months) and folds 24 months into the taxable line total', async () => {
    const dialog = await openEditModal(buildInvoice('INV-MONTHS', 'months'));

    expect(hasInputWithValue(dialog, '24')).toBe(true);
    expect(within(dialog).getAllByText(MONTHS_TAXABLE_LINE_TOTAL).length).toBeGreaterThan(0);
  });

  test('AutoFit leaves room for the duration input, separator and unit selector', async () => {
    const dialog = await openEditModal(buildInvoice('INV-FIT', 'months'));
    const cell = within(dialog).getByDisplayValue('24').closest('td');
    if (!cell) throw new Error('Duration cell not found');
    expect(within(dialog).getByRole('button', { name: 'table.autoFitColumns' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    const column = cell.closest('table')?.querySelectorAll('col')[cell.cellIndex];
    // Number, slash with gaps, translated "Months" at the largest density and cell padding.
    expect(Number.parseInt(column?.style.width ?? '', 10)).toBeGreaterThanOrEqual(
      80 + 14 + 94 + 24,
    );
  });

  test('a years item shows and prices with the displayed value 2', async () => {
    const dialog = await openEditModal(buildInvoice('INV-YEARS', 'years'));

    // Display unit is years, so the input shows 2 instead of the canonical 24 months...
    expect(hasInputWithValue(dialog, '2')).toBe(true);
    expect(hasInputWithValue(dialog, '24')).toBe(false);
    expect(within(dialog).getAllByText(YEARS_TAXABLE_LINE_TOTAL).length).toBeGreaterThan(0);
  });

  test('the invoice summary adds separately rounded taxable and VAT amounts', async () => {
    const invoice = buildInvoice('INV-FRACTIONAL', 'years');
    invoice.items[0] = { ...invoice.items[0], unitPrice: 0.025 / 6, taxRate: 22 };
    Object.assign(invoice, { subtotal: 0.03, taxTotal: 0.01, total: 0.04 });
    const dialog = await openEditModal(invoice);
    expect(within(dialog).getAllByText('0,03 EUR').length).toBeGreaterThan(0);
    expect(within(dialog).getByText('0,01 EUR')).toBeInTheDocument();
    expect(within(dialog).getAllByText('0,04 EUR')).toHaveLength(2);
  });

  test('does not reprice a legacy VAT tie on open or save', async () => {
    const invoice = buildInvoice('INV-TIE', 'months');
    Object.assign(invoice, { subtotal: 0.35, taxTotal: 0.31, total: 0.66 });
    Object.assign(invoice.items[0], {
      quantity: 1,
      unitPrice: 0.35,
      taxRate: 90,
      durationMonths: 1,
    });
    const save = mock(async () => {});
    const dialog = await openEditModal(invoice, save);
    expect(within(dialog).getAllByText('0,66 EUR')).toHaveLength(2);
    fireEvent.submit(
      within(dialog).getByText('common:buttons.save').closest('form') as HTMLFormElement,
    );
    expect(save).toHaveBeenCalledWith(
      invoice.id,
      expect.objectContaining({ subtotal: 0.35, taxTotal: 0.31, total: 0.66 }),
      expect.anything(),
    );
  });

  test('discount balances the displayed gross and taxable totals after editing', async () => {
    const invoice = buildInvoice('INV-DISCOUNT', 'months');
    Object.assign(invoice, { subtotal: 0.7, taxTotal: 0, total: 0.7 });
    Object.assign(invoice.items[0], { quantity: 1, unitPrice: 0.7, taxRate: 0, durationMonths: 1 });
    const dialog = await openEditModal(invoice);
    const fields = within(dialog).getAllByPlaceholderText('0,00');
    fireEvent.change(fields[2], { target: { value: '55' } });
    expect(within(dialog).getByText(/0,38 EUR/)).toBeInTheDocument();
    expect(within(dialog).getAllByText('0,32 EUR')).toHaveLength(2);
  });

  test('keeps editing the created invoice when the draft changes during creation', async () => {
    let finish!: (saved: Invoice) => void;
    const pending = new Promise<Invoice>((resolve) => {
      finish = resolve;
    });
    const add = mock(() => pending);
    const update = mock(async () => {});
    render(
      <ClientsInvoicesView
        invoices={[]}
        clients={clients}
        products={[]}
        onAddInvoice={add}
        onUpdateInvoice={update}
        onDeleteInvoice={mock(() => {})}
        currency="EUR"
      />,
    );
    fireEvent.click(screen.getByText('accounting:clientsInvoices.addInvoice'));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(dialog.querySelector('#client-invoice-client') as HTMLElement);
    fireEvent.click(await screen.findByText(clients[0].name));
    fireEvent.click(within(dialog).getByText('accounting:clientsInvoices.addItem'));
    const description = within(dialog).getByPlaceholderText(
      'accounting:clientsInvoices.descriptionPlaceholder',
    );
    fireEvent.change(description, { target: { value: 'First' } });
    const [qty, price] = within(dialog).getAllByPlaceholderText('0,00');
    fireEvent.change(qty, { target: { value: '1' } });
    fireEvent.change(price, { target: { value: '10' } });
    const vat = within(dialog).getByPlaceholderText('22,00');
    fireEvent.change(vat, { target: { value: '10' } });
    const form = dialog.querySelector('form') as HTMLFormElement;
    fireEvent.submit(form);
    expect(add).toHaveBeenCalledTimes(1);
    fireEvent.change(description, { target: { value: 'Second' } });
    fireEvent.change(vat, { target: { value: '' } });
    expect(within(dialog).getAllByText('12,20 EUR').length).toBeGreaterThan(0);
    fireEvent.submit(form);
    expect(add).toHaveBeenCalledTimes(1);
    expect(update).not.toHaveBeenCalled();
    const saved = buildInvoice('INV-NEW', 'months');
    Object.assign(saved.items[0], {
      description: 'First',
      quantity: 1,
      unitPrice: 10,
      taxRate: 10,
      durationMonths: 1,
      unitOfMeasure: 'unit',
    });
    await act(async () => {
      finish({ ...saved, version: 'created', subtotal: 10, taxTotal: 1, total: 11 });
      await pending;
    });
    fireEvent.submit(form);
    expect(add).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith(
      'INV-NEW',
      expect.objectContaining({
        id: 'INV-NEW',
        total: 12.2,
        items: [expect.objectContaining({ id: 'item-1', description: 'Second', taxRate: 22 })],
      }),
      expect.objectContaining({ version: 'created' }),
    );
  });

  test('an edit during invoice save uses the returned version and keeps the newer notes', async () => {
    const invoice = { ...buildInvoice('INV-SLOW', 'months'), version: 'first' };
    let finish!: (saved: Invoice) => void;
    const pending = new Promise<Invoice>((resolve) => {
      finish = resolve;
    });
    const update = mock(() => pending);
    const dialog = await openEditModal(invoice, update);
    const form = dialog.querySelector('form') as HTMLFormElement;
    fireEvent.submit(form);
    fireEvent.change(dialog.querySelector('#client-invoice-notes') as HTMLElement, {
      target: { value: 'new notes' },
    });
    await act(async () => {
      finish({ ...invoice, version: 'second' });
      await pending;
    });
    fireEvent.submit(form);
    expect(update).toHaveBeenLastCalledWith(
      invoice.id,
      expect.objectContaining({ notes: 'new notes' }),
      expect.objectContaining({ version: 'second' }),
    );
  });

  test('a delayed save leaves a reopened invoice draft intact', async () => {
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const invoice = { ...buildInvoice('INV-SLOW', 'months'), version: 'original' };
    const save = mock(async () => {
      await pending;
      return { ...invoice, version: 'unrelated' };
    });
    const dialog = await openEditModal(invoice, save);
    fireEvent.submit(
      within(dialog).getByText('common:buttons.save').closest('form') as HTMLFormElement,
    );
    expect(save).toHaveBeenCalledTimes(1);
    fireEvent.click(within(dialog).getByText('common:buttons.cancel'));
    fireEvent.click(screen.getByText('Helios Energy Services').closest('tr') as HTMLElement);
    const reopened = await screen.findByRole('dialog');
    fireEvent.change(reopened.querySelector('#client-invoice-notes') as HTMLElement, {
      target: { value: 'new draft' },
    });
    await act(async () => {
      finish();
      await pending;
    });
    expect(within(screen.getByRole('dialog')).getByDisplayValue('new draft')).toBeInTheDocument();
    fireEvent.submit(reopened.querySelector('form') as HTMLFormElement);
    expect(save).toHaveBeenLastCalledWith(
      invoice.id,
      expect.objectContaining({ notes: 'new draft' }),
      expect.objectContaining({ version: 'original' }),
    );
  });

  test('normalizes a blank years duration to the canonical month unit before saving', async () => {
    const onUpdateInvoice = mock((_id: string, _data: Partial<Invoice>) => {});
    const invoice = buildInvoice('INV-BLANK-DURATION', 'months');
    render(
      <ClientsInvoicesView
        invoices={[invoice]}
        clients={clients}
        products={[]}
        onAddInvoice={mock(() => {})}
        onUpdateInvoice={onUpdateInvoice}
        onDeleteInvoice={mock(() => {})}
        currency="EUR"
      />,
    );
    fireEvent.click(screen.getByText('Helios Energy Services').closest('tr') as HTMLElement);
    const dialog = await screen.findByRole('dialog');

    fireEvent.change(within(dialog).getByDisplayValue('24'), { target: { value: '' } });
    const durationUnitButton = within(dialog)
      .getAllByText('sales:clientQuotes.months')
      .map((element) => element.closest('button'))
      .find(Boolean);
    if (!durationUnitButton) throw new Error('Duration unit button not found');
    fireEvent.click(durationUnitButton);
    const yearsOption = (await screen.findAllByText('sales:clientQuotes.years'))
      .map((element) => element.closest('[data-slot="select-item"]'))
      .find(Boolean);
    if (!yearsOption) throw new Error('Years duration option not found');
    fireEvent.click(yearsOption);
    fireEvent.submit(
      within(dialog).getByText('common:buttons.save').closest('form') as HTMLFormElement,
    );

    expect(onUpdateInvoice).toHaveBeenCalledTimes(1);
    const submittedInvoice = onUpdateInvoice.mock.calls[0]?.[1];
    expect(submittedInvoice?.items?.[0]).toEqual(
      expect.objectContaining({ durationMonths: undefined, durationUnit: 'months' }),
    );
  });
});

describe('<ClientsInvoicesView /> line reconciliation', () => {
  const twoLines = (price: number, taxTotal: number, total: number) => {
    const invoice = buildInvoice('INV-CENTS', 'months');
    const items = ['a', 'b'].map((id) => ({
      ...invoice.items[0],
      id,
      quantity: 1,
      durationMonths: 1,
      unitPrice: price,
      taxRate: 22,
    }));
    return { ...invoice, items, subtotal: price * 2, taxTotal, total };
  };

  test.each([
    [0.03, '0,04 EUR', 0.07, '0,08 EUR', '-0,01 EUR', '0,07 EUR'],
    [0.02, '0,02 EUR', 0.05, '0,04 EUR', '+0,01 EUR', '0,05 EUR'],
  ] as const)(
    'explains the signed VAT difference for two lines at %s',
    async (price, line, total, sum, difference, displayedTotal) => {
      const save = mock(async () => {});
      const invoice = twoLines(price, 0.01, total);
      const dialog = await openEditModal(invoice, save);
      const editor = within(dialog);
      expect(within(editor.getByRole('table')).getAllByText(line)).toHaveLength(2);
      expect(
        editor.getByText('accounting:clientsInvoices.lineSum').parentElement,
      ).toHaveTextContent(sum);
      expect(
        editor.getByText('accounting:clientsInvoices.lineRounding').parentElement,
      ).toHaveTextContent(difference);
      expect(
        editor.getByText('accounting:clientsInvoices.total').nextElementSibling,
      ).toHaveTextContent(displayedTotal);
      await act(async () => {
        fireEvent.submit(
          editor.getByText('common:buttons.save').closest('form') as HTMLFormElement,
        );
      });
      expect(save).toHaveBeenCalledWith(
        invoice.id,
        expect.objectContaining({ total, taxTotal: 0.01, items: invoice.items }),
        expect.anything(),
      );
    },
  );

  test('includes discounted lines on other pages in the signed difference', async () => {
    const invoice = buildInvoice('INV-PAGES', 'months');
    invoice.items = Array.from({ length: 6 }, (_, index) => ({
      ...invoice.items[0],
      id: String(index),
      durationMonths: 1,
      quantity: 1,
      unitPrice: 100.05,
      discount: 10,
    }));
    Object.assign(invoice, { subtotal: 540.27, total: 540.27 });
    const editor = within(await openEditModal(invoice));
    expect(within(editor.getByRole('table')).getAllByText('90,05 EUR')).toHaveLength(5);
    expect(editor.getByText('accounting:clientsInvoices.lineSum').parentElement).toHaveTextContent(
      '540,30 EUR',
    );
    expect(
      editor.getByText('accounting:clientsInvoices.lineRounding').parentElement,
    ).toHaveTextContent('-0,03 EUR');
  });

  test('distinguishes a saved historical difference and clears it after a price edit', async () => {
    const editor = within(await openEditModal(twoLines(0.05, 0.01, 0.11)));
    expect(
      editor.getByText('accounting:clientsInvoices.historicalDifference').parentElement,
    ).toHaveTextContent('-0,01 EUR');
    expect(editor.queryByText('accounting:clientsInvoices.lineRounding')).toBeNull();
    expect(
      editor.getByText('accounting:clientsInvoices.total').nextElementSibling,
    ).toHaveTextContent('0,11 EUR');
    fireEvent.change(editor.getAllByDisplayValue('0,05')[0], { target: { value: '1' } });
    expect(editor.queryByText('accounting:clientsInvoices.lineSum')).toBeNull();
  });
});

describe('<ClientsInvoicesView /> paginated item validation', () => {
  test.each([
    ['description', { description: '' }, 'common:validation.required'],
    ['quantity', { quantity: undefined }, 'common:validation.positiveQuantityRequired'],
    [
      'quantity below storage precision',
      { quantity: 0.004 },
      'common:validation.positiveQuantityRequired',
    ],
    ['unit price', { unitPrice: undefined }, 'common:validation.unitPriceRequired'],
  ])('rejects an invalid %s on an unmounted page', async (_field, invalidValues, errorKey) => {
    const onUpdateInvoice = mock(() => {});
    const invoice = buildInvoice('INV-PAGINATED', 'months');
    invoice.items = Array.from({ length: 6 }, (_, index) => ({
      ...invoice.items[0],
      id: `item-${index + 1}`,
      description: `Consulting ${index + 1}`,
    }));
    Object.assign(invoice.items[5], invalidValues);

    render(
      <ClientsInvoicesView
        invoices={[invoice]}
        clients={clients}
        products={[]}
        onAddInvoice={mock(() => {})}
        onUpdateInvoice={onUpdateInvoice}
        onDeleteInvoice={mock(() => {})}
        currency="EUR"
      />,
    );
    fireEvent.click(screen.getByText('Helios Energy Services').closest('tr') as HTMLElement);
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getAllByRole('textbox', { name: 'common:labels.description' }),
    ).toHaveLength(5);

    fireEvent.submit(
      within(dialog).getByText('common:buttons.save').closest('form') as HTMLFormElement,
    );

    expect(onUpdateInvoice).not.toHaveBeenCalled();
    expect(within(dialog).getByText(errorKey)).toBeInTheDocument();
  });
});

describe('ClientsInvoicesView modal styling', () => {
  test('notes section header matches other modal section headers', async () => {
    const source = await readComponentSource('accounting/ClientsInvoicesView.tsx');

    expectSourceContainsAll(source, [
      '<h4 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-primary">',
      '<span className="size-1.5 rounded-full bg-primary"></span>',
      '<FieldLabel htmlFor="client-invoice-notes" className="sr-only">',
      'id="client-invoice-notes"',
    ]);
  });

  test('invoice number field previews the issue-date document code when blank', async () => {
    const source = await readComponentSource('accounting/ClientsInvoicesView.tsx');

    expectSourceContainsAll(source, [
      "useDocumentCodePreview('client_invoice'",
      'date: formData.issueDate',
      'clientInvoiceCodePreview ??',
      'autoCodePreviewDescription',
    ]);
  });

  test('renders invoice items through the shared StandardTable', async () => {
    const source = await readComponentSource('accounting/ClientsInvoicesView.tsx');

    expectSourceContainsAll(source, [
      "import StandardTable, { type Column } from '../shared/StandardTable';",
      'const columns: Column<InvoiceItem>[]',
      '<PackageLines<InvoiceItem>',
      'persistenceKey="accounting.clientInvoices.items"',
      'createLineItemIndexResolver(controller.formData.items)',
    ]);
    expectSourceOmitsAll(source, ['<DocumentLineItemsScrollArea']);
  });

  test('item rows render unit, currency, and percentage beside inputs instead of headers', async () => {
    const source = await readComponentSource('accounting/ClientsInvoicesView.tsx');

    expectSourceContainsAll(source, [
      "header: controller.t('common:labels.price')",
      "header: controller.t('common:labels.discount')",
      '/',
      'suffix={controller.currency}',
      '<span className="shrink-0 text-xs font-medium text-muted-foreground">',
      'const InvoiceItemNumberField',
      'suffix="%"',
      '%',
    ]);
    expectSourceOmitsAll(source, [
      "{t('common:labels.price')} ({currency})",
      "{t('common:labels.discount')}%",
    ]);
  });

  test('exposes a Durata column with a months/years unit selector and folds duration into the taxable line amount (issue #757)', async () => {
    const source = await readComponentSource('accounting/ClientsInvoicesView.tsx');

    expectSourceContainsAll(source, [
      // The Durata column header + per-row duration input wired through the shared value parser.
      "header: controller.t('sales:clientQuotes.durationColumn', { defaultValue: 'Duration' })",
      "'durationMonths',",
      'parseDurationValueToMonths(value, unit)',
      // The input shows the display value in the chosen unit, with a months/years selector.
      'getDurationInputValue(item)',
      '<DurationUnitSelector',
      // The taxable amount uses the numeric value displayed in the selected duration unit.
      'getEffectiveDurationMultiplier(item)',
    ]);
    // The old months-only parser is gone now that the unit is selectable.
    expectSourceOmitsAll(source, ['parseDurationMonthsInput']);
  });
});

describe('<ClientsInvoicesView /> product quick-view shortcut', () => {
  afterEach(() => {
    document.body.style.overflow = '';
  });

  const productsWithLink: Product[] = [
    {
      id: 'product-1',
      name: 'Consulting',
      productCode: 'C-1',
      costo: 50,
      molPercentage: 20,
      costUnit: 'unit',
      type: 'supply',
    },
  ];

  const invoiceWithProduct: Invoice = {
    id: 'INV-LINK',
    clientId: 'client-1',
    clientName: 'Helios Energy Services',
    issueDate: '2026-01-01',
    dueDate: '2026-02-01',
    status: 'draft',
    subtotal: 0,
    taxTotal: 0,
    total: 0,
    amountPaid: 0,
    notes: '',
    items: [
      {
        id: 'item-1',
        invoiceId: 'INV-LINK',
        productId: 'product-1',
        description: 'Consulting',
        unitOfMeasure: 'unit',
        quantity: 1,
        unitPrice: 100,
        discount: 0,
        taxRate: 0,
      },
    ],
    createdAt: Date.UTC(2026, 0, 1),
    updatedAt: Date.UTC(2026, 0, 1),
  };

  const open = (extraProps: Record<string, unknown> = {}) => {
    render(
      <ClientsInvoicesView
        invoices={[invoiceWithProduct]}
        clients={clients}
        products={productsWithLink}
        onAddInvoice={mock(() => {})}
        onUpdateInvoice={mock(() => {})}
        onDeleteInvoice={mock(() => {})}
        currency="EUR"
        {...extraProps}
      />,
    );
    fireEvent.click(screen.getByText('Helios Energy Services').closest('tr') as HTMLElement);
    return screen.findByRole('dialog');
  };

  test('opens the referenced product on its pre-filtered page', async () => {
    const dialog = await open();
    const productLinks = within(dialog).getAllByRole('link', {
      name: 'sales:clientQuotes.openProductInNewTab',
    });
    expect(productLinks.length).toBeGreaterThan(0);
    for (const link of productLinks) {
      expect(link).toHaveAttribute('href', '#/catalog/internal-listing?filterId=product-1');
      expect(link).toHaveAttribute('target', '_blank');
    }
    // StandardTable cells have no floating-field gutter, so the shortcut stays inline.
    expect(productLinks.some((link) => link.className.includes('lg:absolute'))).toBe(false);
  });

  test('hides the product shortcut entirely without internal-listing access', async () => {
    const dialog = await open({ canViewInternalListing: false });
    expect(
      within(dialog).queryAllByRole('link', { name: 'sales:clientQuotes.openProductInNewTab' }),
    ).toHaveLength(0);
    expect(
      within(dialog).queryAllByRole('button', {
        name: 'sales:clientQuotes.productShortcutUnavailable',
      }),
    ).toHaveLength(0);
  });

  test('keeps the shortcut visible but disabled when the product is not loaded', async () => {
    // Same invoice line (productId 'product-1') but the product list is empty → the
    // shortcut has nothing to open and renders disabled rather than as a link.
    const dialog = await open({ products: [] });
    expect(
      within(dialog).queryAllByRole('link', { name: 'sales:clientQuotes.openProductInNewTab' }),
    ).toHaveLength(0);
    expect(
      within(dialog).getAllByRole('button', {
        name: 'sales:clientQuotes.productShortcutUnavailable',
      }).length,
    ).toBeGreaterThan(0);
  });
});

describe('<ClientsInvoicesView /> line-item delete confirmation', () => {
  const openEditor = async () => {
    render(
      <ClientsInvoicesView
        invoices={[buildInvoice('INV-DEL', 'months')]}
        clients={clients}
        products={[]}
        onAddInvoice={mock(() => {})}
        onUpdateInvoice={mock(() => {})}
        onDeleteInvoice={mock(() => {})}
        currency="EUR"
      />,
    );
    fireEvent.click(screen.getByText('Helios Energy Services').closest('tr') as HTMLElement);
    return screen.findByRole('dialog');
  };

  test('confirms before removing a product line and removes it only after confirming', async () => {
    const dialog = await openEditor();
    const rowDeletes = rowDeleteButtons(dialog);
    expect(rowDeletes.length).toBeGreaterThan(0);

    // Clicking the trash icon must NOT remove the row immediately — it opens a confirmation.
    fireEvent.click(await openRowDeleteButton(dialog));
    const confirmUi = await screen.findByTestId('line-delete-confirm');
    expect(within(confirmUi).getByTestId('line-delete-title')).toHaveTextContent(
      'accounting:clientsInvoices.removeProductTitle',
    );
    expect(rowDeleteButtons(dialog)).toHaveLength(rowDeletes.length);

    fireEvent.click(within(confirmUi).getByTestId('line-delete-confirm-btn'));
    await waitFor(() => {
      expect(rowDeleteButtons(dialog)).toHaveLength(0);
    });
  });

  test('keeps the product line when the confirmation is dismissed', async () => {
    const dialog = await openEditor();
    const rowDeletes = rowDeleteButtons(dialog);

    fireEvent.click(await openRowDeleteButton(dialog));
    fireEvent.click(await screen.findByTestId('line-delete-cancel'));

    await waitFor(() => {
      expect(screen.queryByTestId('line-delete-confirm')).not.toBeInTheDocument();
    });
    expect(rowDeleteButtons(dialog)).toHaveLength(rowDeletes.length);
  });
});

describe('<ClientsInvoicesView /> new line identity', () => {
  test('uses the historical pricing contract for a line added to a legacy invoice', async () => {
    const onUpdateInvoice = mock((_id: string, _data: Partial<Invoice>) => {});
    const invoice = buildInvoice('INV-LEGACY-ADD', 'months');
    invoice.items = invoice.items.map((item) => ({ ...item, pricingSemanticsVersion: 1 as const }));
    render(
      <ClientsInvoicesView
        invoices={[invoice]}
        clients={clients}
        products={[]}
        onAddInvoice={mock(() => {})}
        onUpdateInvoice={onUpdateInvoice}
        onDeleteInvoice={mock(() => {})}
        currency="EUR"
      />,
    );
    fireEvent.click(screen.getByText('Helios Energy Services').closest('tr') as HTMLElement);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByText('accounting:clientsInvoices.addItem'));

    const descriptions = within(dialog).getAllByPlaceholderText(
      'accounting:clientsInvoices.descriptionPlaceholder',
    );
    const addedDescription = descriptions.at(-1);
    if (!addedDescription) throw new Error('Added invoice line is missing its description input');
    fireEvent.change(addedDescription, { target: { value: 'Added legacy line' } });
    const blankDecimalInputs = within(dialog)
      .getAllByPlaceholderText('0,00')
      .filter((input) => input instanceof HTMLInputElement && input.value === '');
    const [quantityInput, unitPriceInput] = blankDecimalInputs;
    if (!quantityInput || !unitPriceInput) throw new Error('Added invoice line is missing inputs');
    fireEvent.change(quantityInput, { target: { value: '1' } });
    fireEvent.change(unitPriceInput, { target: { value: '10' } });
    fireEvent.submit(
      within(dialog).getByText('common:buttons.save').closest('form') as HTMLFormElement,
    );

    expect(onUpdateInvoice).toHaveBeenCalledTimes(1);
    const submittedItems = onUpdateInvoice.mock.calls[0]?.[1].items;
    expect(submittedItems?.at(-1)).toEqual(expect.objectContaining({ pricingSemanticsVersion: 1 }));
  });

  test('shows placeholders instead of numeric defaults on a new invoice line', async () => {
    render(
      <ClientsInvoicesView
        invoices={[]}
        clients={clients}
        products={[]}
        onAddInvoice={mock(() => {})}
        onUpdateInvoice={mock(() => {})}
        onDeleteInvoice={mock(() => {})}
        currency="EUR"
      />,
    );
    fireEvent.click(screen.getByText('accounting:clientsInvoices.addInvoice'));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByText('accounting:clientsInvoices.addItem'));

    await waitFor(() => {
      const decimalInputs = within(dialog).getAllByPlaceholderText('0,00') as HTMLInputElement[];
      expect(decimalInputs.length).toBeGreaterThanOrEqual(3);
      expect(decimalInputs.every((input) => input.value === '')).toBe(true);
      expect(within(dialog).getByPlaceholderText('0')).toHaveValue('');
      expect(within(dialog).getByPlaceholderText('22,00')).toHaveValue('');
    });
  });

  test('keeps the existing subtotal when a blank line is added', async () => {
    const dialog = await openEditModal(buildInvoice('INV-BLANK-LINE', 'months'));
    fireEvent.click(within(dialog).getByText('accounting:clientsInvoices.addItem'));

    const subtotalLabel = within(dialog).getByText('accounting:clientsInvoices.subtotal');
    expect(subtotalLabel.nextElementSibling).toHaveTextContent('7.200,00 EUR');
  });

  test('keeps rapidly-added rows independently editable when the clock value is unchanged', async () => {
    const dateNowSpy = spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
    try {
      render(
        <ClientsInvoicesView
          invoices={[]}
          clients={clients}
          products={[]}
          onAddInvoice={mock(() => {})}
          onUpdateInvoice={mock(() => {})}
          onDeleteInvoice={mock(() => {})}
          currency="EUR"
        />,
      );
      fireEvent.click(screen.getByText('accounting:clientsInvoices.addInvoice'));
      const dialog = await screen.findByRole('dialog');
      const addItemButton = within(dialog).getByText('accounting:clientsInvoices.addItem');

      fireEvent.click(addItemButton);
      fireEvent.click(addItemButton);

      const descriptionInputs = await waitFor(() => {
        const inputs = within(dialog).getAllByPlaceholderText(
          'accounting:clientsInvoices.descriptionPlaceholder',
        ) as HTMLInputElement[];
        expect(inputs).toHaveLength(2);
        return inputs;
      });
      fireEvent.change(descriptionInputs[1], { target: { value: 'Second line' } });

      expect(descriptionInputs[0].value).toBe('');
      expect(descriptionInputs[1].value).toBe('Second line');
    } finally {
      dateNowSpy.mockRestore();
    }
  });
});
