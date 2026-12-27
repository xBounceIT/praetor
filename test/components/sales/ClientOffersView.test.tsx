import { afterEach, beforeEach, describe, expect, mock, spyOn } from 'bun:test';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Client, ClientOffer, Product, SupplierQuote } from '../../../types';
import { installI18nMock } from '../../helpers/i18n';
import { LineDeleteConfirmStub } from '../../helpers/lineItemDeleteConfirm';
import { reactTest as test } from '../../helpers/reactTest';
import { renderWithActions } from '../../helpers/render';
const render = renderWithActions(
  'sales.client_offers.accept',
  'sales.client_offers.deny',
  'sales.client_offers.history',
  'sales.client_offers.restore',
  'sales.client_offers.transition',
);
import { openRowDeleteButton, rowDeleteButtons } from '../../helpers/rowDeleteButtons';
import {
  expectSourceContainsAll,
  expectSourceOmitsAll,
  readComponentSource,
} from '../modalStylingTestUtils';

installI18nMock({ includeInterpolatedValues: true });

mock.module('../../../components/sales/OfferVersionsPanel', () => ({
  default: () => null,
}));

// Other suites globally stub DeleteConfirmModal (Bun's mock.module is process-wide and
// last-write-wins), so pin the shared deterministic stub against this file's binding.
mock.module('../../../components/shared/DeleteConfirmModal', () => ({
  default: LineDeleteConfirmStub,
}));

const ClientOffersView = (await import('../../../components/sales/ClientOffersView')).default;

const clients: Client[] = [
  { id: 'c-1', name: 'Acme Corp' },
  { id: 'c-2', name: 'Globex Industries' },
];

const products: Product[] = [];
const supplierQuotes: SupplierQuote[] = [];

const buildOffer = (overrides: Partial<ClientOffer>): ClientOffer => ({
  id: 'O-base',
  description: 'Commercial support package',
  linkedQuoteId: '',
  clientId: 'c-1',
  clientName: 'Acme Corp',
  items: [
    {
      id: 'item-1',
      offerId: overrides.id ?? 'O-base',
      productId: 'p-1',
      productName: 'Widget',
      quantity: 1,
      unitPrice: 100,
      productCost: 50,
      productMolPercentage: 50,
      unitType: 'unit',
    },
  ],
  paymentTerms: 'immediate',
  discount: 0,
  discountType: 'percentage',
  status: 'draft',
  deliveryDate: null,
  expirationDate: '2099-12-31',
  notes: '',
  createdAt: 1_700_000_000_000,
  updatedAt: 1_700_000_000_000,
  ...overrides,
});

const acmeDraft = buildOffer({ id: 'O-ACME-DRAFT', clientId: 'c-1', clientName: 'Acme Corp' });
const globexSent = buildOffer({
  id: 'O-GLOBEX-SENT',
  clientId: 'c-2',
  clientName: 'Globex Industries',
  status: 'sent',
  deliveryDate: '2026-05-14',
  discount: 10,
  items: [
    {
      id: 'item-2',
      offerId: 'O-GLOBEX-SENT',
      productId: 'p-2',
      productName: 'Service',
      quantity: 2,
      unitPrice: 100,
      productCost: 60,
      productMolPercentage: 40,
      unitType: 'unit',
    },
  ],
  paymentTerms: '30gg',
});
const terminalAccepted = buildOffer({
  id: 'O-ACME-ACCEPTED',
  status: 'accepted',
});
const terminalDenied = buildOffer({
  id: 'O-ACME-DENIED',
  status: 'denied',
});

const baseProps = {
  offers: [acmeDraft, globexSent],
  clients,
  products,
  supplierQuotes,
  offerIdsWithOrders: new Set<string>(),
  onAddOffer: () => {},
  onUpdateOffer: () => {},
  onDeleteOffer: () => {},
  currency: 'EUR',
};

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  document.body.style.overflow = '';
});

describe('<ClientOffersView /> list', () => {
  test('exposes an editable free-text description in the create dialog', () => {
    render(<ClientOffersView {...baseProps} />);

    fireEvent.click(screen.getByRole('button', { name: 'sales:clientOffers.addOffer' }));
    const description = screen.getByRole('textbox', { name: 'sales:clientOffers.description' });
    fireEvent.change(description, { target: { value: 'Managed service renewal' } });

    expect(description).toHaveValue('Managed service renewal');
    expect(description).toBeEnabled();
    expect(description.closest('[data-slot="field"]')).toHaveClass('w-full');
    expect(description.closest('.grid')).toBeNull();
  });

  test('renders the client before the offer and keeps the remaining columns in order', () => {
    render(<ClientOffersView {...baseProps} />);
    const headers = screen.getAllByRole('columnheader').map((header) => header.textContent);
    expect(headers.slice(0, 12)).toEqual([
      'sales:clientOffers.clientColumn',
      'sales:clientOffers.offerColumn',
      'sales:clientOffers.description',
      'sales:clientOffers.deliveryDateColumn',
      'sales:clientOffers.subtotal',
      'sales:clientOffers.discountPercentColumn',
      'common:labels.totalDiscount',
      'sales:clientOffers.discountedTotalColumn',
      'sales:clientOffers.margin',
      'sales:clientOffers.molColumn',
      'sales:clientOffers.paymentTermsColumn',
      'sales:clientOffers.statusColumn',
    ]);
    expect(screen.getAllByText('Commercial support package').length).toBeGreaterThan(0);
  });

  test('renders delivery date, MOL, and payment terms in offer rows', () => {
    render(<ClientOffersView {...baseProps} />);
    expect(screen.getByText('5/14/2026')).toBeInTheDocument();
    // MOL column shows the margin percentage with two decimals (issue #780).
    expect(screen.getByText('33,33%')).toBeInTheDocument();
    expect(screen.getByText('crm:paymentTerms.30gg')).toBeInTheDocument();
  });

  test('scales offer-row totals by a line item duration (issue #757)', () => {
    const durationOffer = buildOffer({
      id: 'O-DURATION',
      items: [
        {
          id: 'dur-item',
          offerId: 'O-DURATION',
          productId: 'p-1',
          productName: 'Service',
          quantity: 2,
          unitPrice: 100,
          productCost: 60,
          productMolPercentage: 40,
          // Keep the fixture hours-based while verifying that duration scales the displayed total.
          unitType: 'hours',
          durationMonths: 3,
        },
      ],
    });
    render(<ClientOffersView {...baseProps} offers={[durationOffer]} />);
    // Subtotal (revenue) = 100 × 2 × 3 = 600 (would be 200 without duration).
    expect(screen.getAllByText('600,00 EUR').length).toBeGreaterThan(0);
    // Margin = 600 − (60 × 2 × 3 = 360) = 240, which only holds when both scale by duration.
    expect(screen.getAllByText('240,00 EUR').length).toBeGreaterThan(0);
  });

  test('a years duration prices using the displayed year value', () => {
    const yearsOffer = buildOffer({
      id: 'O-YEARS',
      items: [
        {
          id: 'years-item',
          offerId: 'O-YEARS',
          productId: 'p-1',
          productName: 'Service',
          quantity: 2,
          unitPrice: 100,
          productCost: 60,
          productMolPercentage: 40,
          // Keep the fixture hours-based while verifying the displayed-year multiplier.
          unitType: 'hours',
          durationMonths: 24,
          durationUnit: 'years',
        },
      ],
    });
    render(<ClientOffersView {...baseProps} offers={[yearsOffer]} />);
    expect(screen.getAllByText('400,00 EUR').length).toBeGreaterThan(0);
    expect(screen.getAllByText('160,00 EUR').length).toBeGreaterThan(0);
  });

  test('renders fixed discounts as equivalent percentages in offer rows', () => {
    const fixedDiscountOffer = buildOffer({
      id: 'O-FIXED-DISCOUNT',
      discount: 15,
      discountType: 'currency',
    });

    render(<ClientOffersView {...baseProps} offers={[fixedDiscountOffer]} />);

    expect(screen.getByText('15%')).toBeInTheDocument();
    expect(screen.queryByText('15 EUR')).not.toBeInTheDocument();
    expect(screen.getByText('-15,00 EUR')).toBeInTheDocument();
  });

  test('sorts the global discount column by equivalent percentage', async () => {
    const user = userEvent.setup();
    const percentageDiscountOffer = buildOffer({
      id: 'O-PERCENT-10',
      discount: 10,
      discountType: 'percentage',
    });
    const fixedDiscountOffer = buildOffer({
      id: 'O-FIXED-5',
      discount: 10,
      discountType: 'currency',
      items: [
        {
          id: 'item-fixed',
          offerId: 'O-FIXED-5',
          productId: 'p-fixed',
          productName: 'Fixed discount service',
          quantity: 2,
          unitPrice: 100,
          productCost: 60,
          productMolPercentage: 40,
          unitType: 'unit',
        },
      ],
    });
    const zeroDiscountOffer = buildOffer({
      id: 'O-ZERO',
      discount: 0,
      discountType: 'percentage',
    });

    render(
      <ClientOffersView
        {...baseProps}
        offers={[zeroDiscountOffer, fixedDiscountOffer, percentageDiscountOffer]}
      />,
    );

    const sortButton = screen.getByRole('button', {
      name: 'sales:clientOffers.discountPercentColumn',
    });
    expect(sortButton).toBeEnabled();
    await user.click(sortButton);

    await waitFor(() => {
      const rows = screen
        .getAllByRole('row')
        .slice(1)
        .map((row) => row.textContent ?? '');
      expect(rows[0]).toContain('O-PERCENT-10');
      expect(rows[1]).toContain('O-FIXED-5');
      expect(rows[2]).toContain('O-ZERO');
    });
  });

  test('renders every offer passed in (no external search/status filter)', () => {
    render(<ClientOffersView {...baseProps} />);
    expect(screen.getByText('O-ACME-DRAFT')).toBeInTheDocument();
    expect(screen.getByText('O-GLOBEX-SENT')).toBeInTheDocument();
  });

  test('does not render the external search input or status filter', () => {
    render(<ClientOffersView {...baseProps} />);
    expect(
      screen.queryByPlaceholderText('sales:clientOffers.searchPlaceholder'),
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText('sales:clientOffers.filterByStatus')).not.toBeInTheDocument();
  });

  test('column status filter shows localized labels, not raw status keys', () => {
    render(<ClientOffersView {...baseProps} />);
    const statusFilterTrigger = screen.getByLabelText(
      `table.filters sales:clientOffers.statusColumn`,
    );
    fireEvent.click(statusFilterTrigger);
    expect(screen.getByText('sales:clientOffers.statusDraft')).toBeInTheDocument();
    expect(screen.getByText('sales:clientOffers.statusSent')).toBeInTheDocument();
    expect(screen.queryByRole('menuitemcheckbox', { name: 'draft' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitemcheckbox', { name: 'sent' })).not.toBeInTheDocument();
  });
});

describe('<ClientOffersView /> revision creation', () => {
  test('sends a draft immediately without asking for a revision title', async () => {
    const user = userEvent.setup();
    const onUpdateOffer = mock((_id: string, _updates: Partial<ClientOffer>) => Promise.resolve());
    render(
      <ClientOffersView
        {...baseProps}
        offers={[buildOffer({ id: 'O-TITLE' })]}
        onUpdateOffer={onUpdateOffer}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'table.rowActions' }));
    await user.click(await screen.findByRole('menuitem', { name: 'sales:clientOffers.markSent' }));

    await waitFor(() =>
      expect(onUpdateOffer).toHaveBeenCalledWith(
        'O-TITLE',
        {
          updatedAt: acmeDraft.updatedAt,
          status: 'sent',
        },
        expect.objectContaining({ key: expect.any(String) }),
      ),
    );
    expect(
      screen.queryByRole('textbox', { name: 'revisionTitleDialog.fieldLabel' }),
    ).not.toBeInTheDocument();
  });
});

describe('<ClientOffersView /> terminal status revert action', () => {
  test('hides terminal revert when caller is not privileged', () => {
    render(<ClientOffersView {...baseProps} offers={[terminalAccepted, terminalDenied]} />);

    expect(
      screen.queryByRole('menuitem', { name: 'sales:clientOffers.revertToDraft' }),
    ).not.toBeInTheDocument();
  });

  for (const canView of [true, false]) {
    test(`linked order actions on direct load with view permission ${canView}`, async () => {
      const user = userEvent.setup();
      const onViewOrder = mock(() => {});
      render(
        <ClientOffersView
          {...baseProps}
          offers={[
            {
              ...terminalAccepted,
              hasLinkedOrder: true,
              linkedOrderId: canView ? 'ord-1' : undefined,
            },
          ]}
          canRevertTerminalStatus
          onRevertOfferToDraft={() => {}}
          onCreateClientsOrder={() => {}}
          onViewOrder={canView ? onViewOrder : undefined}
        />,
      );
      await user.click(screen.getByRole('button', { name: 'table.rowActions' }));
      const menu = within(await screen.findByRole('menu'));
      const actions = menu.getAllByRole('menuitem').map((item) => item.getAttribute('aria-label'));
      expect(actions).not.toContain('sales:clientOffers.revertToDraft');
      expect(actions).not.toContain('sales:clientOffers.createOrder');
      if (canView) {
        await user.click(menu.getByText('accounting:clientsOrders.viewOrder'));
        expect(onViewOrder).toHaveBeenCalledWith('ord-1');
      } else expect(actions).not.toContain('accounting:clientsOrders.viewOrder');
    });
  }

  test('confirms terminal revert with an optional audit reason', async () => {
    const user = userEvent.setup();
    const onRevertOfferToDraft = mock(() => Promise.resolve());
    render(
      <ClientOffersView
        {...baseProps}
        offers={[terminalAccepted]}
        canRevertTerminalStatus
        onRevertOfferToDraft={onRevertOfferToDraft}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'table.rowActions' }));
    await user.click(await screen.findByTestId('client-offer-revert-O-ACME-ACCEPTED'));
    await user.type(screen.getByLabelText('sales:clientOffers.revertReasonLabel'), 'wrong status');
    await user.click(
      screen.getByRole('button', { name: 'sales:clientOffers.confirmRevertToDraft' }),
    );

    await waitFor(() =>
      expect(onRevertOfferToDraft).toHaveBeenCalledWith(
        'O-ACME-ACCEPTED',
        'wrong status',
        expect.objectContaining({ key: expect.any(String) }),
      ),
    );
  });
});

describe('<ClientOffersView /> sent status revert action', () => {
  test('reverts a valid sent offer to draft through the normal update callback', async () => {
    const user = userEvent.setup();
    const onUpdateOffer = mock(() => Promise.resolve());
    render(<ClientOffersView {...baseProps} offers={[globexSent]} onUpdateOffer={onUpdateOffer} />);

    await user.click(screen.getByRole('button', { name: 'table.rowActions' }));
    await user.click(
      await screen.findByRole('menuitem', { name: 'sales:clientOffers.revertToDraft' }),
    );

    await waitFor(() =>
      expect(onUpdateOffer).toHaveBeenCalledWith(
        'O-GLOBEX-SENT',
        {
          updatedAt: globexSent.updatedAt,
          status: 'draft',
        },
        expect.objectContaining({ key: expect.any(String) }),
      ),
    );
  });
});

describe('<ClientOffersView /> discount summary', () => {
  test('labels a fixed global discount as part of total discounts', () => {
    const fixedDiscountOffer = buildOffer({
      id: 'O-FIXED-DISCOUNT',
      discount: 15,
      discountType: 'currency',
    });

    render(<ClientOffersView {...baseProps} offers={[fixedDiscountOffer]} />);

    fireEvent.click(screen.getByText('O-FIXED-DISCOUNT'));

    expect(screen.getByText('sales:clientOffers.editOffer')).toBeInTheDocument();
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('common:labels.totalDiscount')).toBeInTheDocument();
    expect(within(dialog).getByText('-15,00 EUR')).toBeInTheDocument();
  });

  test('combines line and global discounts', () => {
    const discountedOffer = buildOffer({
      id: 'O-COMBINED-DISCOUNT',
      discount: 10,
      items: [
        {
          ...buildOffer({}).items[0],
          offerId: 'O-COMBINED-DISCOUNT',
          discount: 10,
        },
      ],
    });

    render(<ClientOffersView {...baseProps} offers={[discountedOffer]} />);

    fireEvent.click(screen.getByText('O-COMBINED-DISCOUNT'));

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('common:labels.totalDiscount')).toBeInTheDocument();
    expect(within(dialog).getByText('(19,00%)')).toHaveClass('text-amber-600');
    expect(within(dialog).getByText('-19,00 EUR')).toBeInTheDocument();
  });
});

describe('<ClientOffersView /> source-quote header action', () => {
  test('shows a header "view quote" action for a linked offer', async () => {
    const user = userEvent.setup();
    const onViewQuote = mock(() => {});
    const linkedOffer = buildOffer({ id: 'O-LINKED', linkedQuoteId: 'Q0001' });

    render(<ClientOffersView {...baseProps} offers={[linkedOffer]} onViewQuote={onViewQuote} />);

    fireEvent.click(screen.getByText('O-LINKED'));

    expect(screen.queryByText('sales:clientOffers.sourceQuote')).not.toBeInTheDocument();
    expect(screen.queryByText('Q0001')).not.toBeInTheDocument();

    const viewButton = screen.getByRole('button', { name: 'sales:clientOffers.viewLinkedQuote' });
    expect(viewButton.getAttribute('data-variant')).toBe('outline');
    expect(viewButton.getAttribute('data-variant')).not.toBe('link');

    await user.click(viewButton);
    expect(onViewQuote).toHaveBeenCalledWith('Q0001');
  });
});

describe('<ClientOffersView /> quick-view shortcuts', () => {
  const linkedProducts: Product[] = [
    {
      id: 'prod-off',
      name: 'Solar Panel',
      productCode: 'SP-100',
      costo: 50,
      molPercentage: 20,
      costUnit: 'unit',
      type: 'supply',
    },
  ];
  const linkedSupplierQuote: SupplierQuote = {
    id: 'SQ-OFF',
    supplierId: 'sup-1',
    supplierName: 'Acme Supplies',
    items: [
      {
        id: 'sqi-off',
        quoteId: 'SQ-OFF',
        productId: 'prod-off',
        productName: 'Solar Panel',
        quantity: 1,
        listPrice: 60,
        discountPercent: 0,
        unitPrice: 60,
        unitType: 'unit',
      },
    ],
    paymentTerms: 'immediate',
    status: 'accepted',
    expirationDate: '2099-12-31',
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
  };
  const linkedOffer = buildOffer({
    id: 'O-SHORTCUT',
    items: [
      {
        id: 'item-link',
        offerId: 'O-SHORTCUT',
        productId: 'prod-off',
        productName: 'Solar Panel',
        quantity: 1,
        unitPrice: 100,
        productCost: 60,
        productMolPercentage: 40,
        unitType: 'unit',
        supplierQuoteId: 'SQ-OFF',
        supplierQuoteItemId: 'sqi-off',
      },
    ],
  });

  test('opens the referenced supplier quote and product from the row actions menu', async () => {
    const user = userEvent.setup();
    render(
      <ClientOffersView
        {...baseProps}
        offers={[linkedOffer]}
        products={linkedProducts}
        supplierQuotes={[linkedSupplierQuote]}
      />,
    );
    // Clicking the row opens the edit dialog; shortcuts live in the line's actions menu.
    fireEvent.click(screen.getByText('O-SHORTCUT'));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByLabelText('table.rowActions'));

    const supplierLinks = await screen.findAllByRole('menuitem', {
      name: 'sales:clientQuotes.openSupplierQuoteInNewTab',
    });
    expect(supplierLinks.length).toBeGreaterThan(0);
    for (const link of supplierLinks) {
      expect(link).toHaveAttribute('href', '#/sales/supplier-quotes?filterId=SQ-OFF');
      expect(link).toHaveAttribute('target', '_blank');
    }

    const productLinks = screen.getAllByRole('menuitem', {
      name: 'sales:clientQuotes.openProductInNewTab',
    });
    expect(productLinks.length).toBeGreaterThan(0);
    for (const link of productLinks) {
      expect(link).toHaveAttribute('href', '#/catalog/internal-listing?filterId=prod-off');
      expect(link).toHaveAttribute('target', '_blank');
    }

    expect(
      supplierLinks.every((link) =>
        Boolean(link.closest('[data-standard-table-action-menu="true"]')),
      ),
    ).toBe(true);
    expect(
      productLinks.every((link) =>
        Boolean(link.closest('[data-standard-table-action-menu="true"]')),
      ),
    ).toBe(true);
  });

  test('hides each shortcut when the user cannot access the referenced view', async () => {
    const user = userEvent.setup();
    render(
      <ClientOffersView
        {...baseProps}
        offers={[linkedOffer]}
        products={linkedProducts}
        supplierQuotes={[linkedSupplierQuote]}
        canViewSupplierQuotes={false}
        canViewInternalListing={false}
      />,
    );
    fireEvent.click(screen.getByText('O-SHORTCUT'));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByLabelText('table.rowActions'));

    // No access → hidden entirely (no active link and no disabled placeholder).
    expect(
      screen.queryAllByRole('menuitem', { name: 'sales:clientQuotes.openSupplierQuoteInNewTab' }),
    ).toHaveLength(0);
    expect(
      screen.queryAllByRole('menuitem', { name: 'sales:clientQuotes.openProductInNewTab' }),
    ).toHaveLength(0);
    expect(
      screen.queryAllByRole('menuitem', {
        name: 'sales:clientQuotes.supplierQuoteShortcutUnavailable',
      }),
    ).toHaveLength(0);
    expect(
      screen.queryAllByRole('menuitem', { name: 'sales:clientQuotes.productShortcutUnavailable' }),
    ).toHaveLength(0);
  });

  test('keeps the shortcut visible but disabled when the line references nothing', async () => {
    const user = userEvent.setup();
    // Base offer line: productId 'p-1' (not in the empty products list) and no
    // supplier-quote link → both shortcuts render disabled, never as active links.
    render(<ClientOffersView {...baseProps} offers={[acmeDraft]} />);
    fireEvent.click(screen.getByText('O-ACME-DRAFT'));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByLabelText('table.rowActions'));

    expect(
      screen.queryAllByRole('menuitem', { name: 'sales:clientQuotes.openProductInNewTab' }),
    ).toHaveLength(0);
    expect(
      screen.getAllByRole('menuitem', { name: 'sales:clientQuotes.productShortcutUnavailable' })
        .length,
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByRole('menuitem', {
        name: 'sales:clientQuotes.supplierQuoteShortcutUnavailable',
      }).length,
    ).toBeGreaterThan(0);
  });
});

describe('<ClientOffersView /> dark-mode banners (issue #768)', () => {
  test('dialog warning banners avoid light-only amber classes', async () => {
    const viewSource = await readComponentSource('sales/ClientOffersView.tsx');
    const bannerSource = await readComponentSource('shared/ModalReadOnlyStatusBanner.tsx');
    // Read-only status uses the shared banner with translucent amber plus an explicit dark-mode
    // text color, matching the dark-mode-compatible accounting orders banners.
    expectSourceContainsAll(viewSource, ["from '../shared/ModalReadOnlyStatusBanner'"]);
    expectSourceContainsAll(bannerSource, [
      'border border-amber-500/30 bg-amber-500/10',
      'dark:text-amber-300',
    ]);
    // The old light-only banner backgrounds (a pale cream slab on the dark dialog) are gone.
    expectSourceOmitsAll(viewSource, [
      'border border-amber-200 bg-amber-50',
      'border border-amber-300 bg-amber-50',
    ]);
  });
});

describe('<ClientOffersView /> supplier-quote item labels', () => {
  test('an existing line keeps its label when the accepted supplier quote is past-dated', () => {
    // The picker hides past-dated accepted quotes from NEW sourcing (intentional, #154), but an
    // existing line's display label must resolve across ALL supplier quotes — the link is intact
    // and the server-side sourcing gate still accepts the item.
    const pastDatedAccepted: SupplierQuote = {
      id: 'SQ-OLD',
      supplierId: 'sup-1',
      supplierName: 'Acme Supplies',
      items: [
        {
          id: 'sqi-old',
          quoteId: 'SQ-OLD',
          productId: 'p-1',
          productName: 'Widget',
          quantity: 1,
          listPrice: 60,
          discountPercent: 0,
          unitPrice: 60,
          unitType: 'unit',
        },
      ],
      paymentTerms: 'immediate',
      status: 'accepted',
      expirationDate: '2000-01-01',
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_000_000,
    };
    const offer = buildOffer({
      id: 'O-OLD-SOURCE',
      items: [
        {
          id: 'item-old',
          offerId: 'O-OLD-SOURCE',
          productId: 'p-1',
          productName: 'Widget',
          quantity: 1,
          unitPrice: 100,
          productCost: 50,
          productMolPercentage: 50,
          unitType: 'unit',
          supplierQuoteId: 'SQ-OLD',
          supplierQuoteItemId: 'sqi-old',
        },
      ],
    });

    render(
      <ClientOffersView {...baseProps} offers={[offer]} supplierQuotes={[pastDatedAccepted]} />,
    );
    fireEvent.click(screen.getByText('O-OLD-SOURCE'));

    expect(screen.getAllByText('[SQ-OLD] Acme Supplies · Widget (60,00)').length).toBeGreaterThan(
      0,
    );
  });
});

describe('<ClientOffersView /> supplier-data sync affordances (#779)', () => {
  test('shows the stale-data button and pulls the latest supplier values on click', async () => {
    const supplierQuote: SupplierQuote = {
      id: 'SQ-LIVE',
      supplierId: 'sup-1',
      supplierName: 'Acme Supplies',
      items: [
        {
          id: 'sqi-live',
          quoteId: 'SQ-LIVE',
          productId: 'p-1',
          productName: 'Widget',
          // Current supplier values differ from the line's snapshot below → stale.
          quantity: 4,
          listPrice: 80,
          discountPercent: 0,
          unitPrice: 80,
          unitType: 'hours',
        },
      ],
      paymentTerms: 'immediate',
      status: 'draft',
      expirationDate: '2999-12-31',
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_000_000,
    };
    const staleOffer = buildOffer({
      id: 'O-STALE',
      items: [
        {
          id: 'item-stale',
          offerId: 'O-STALE',
          productId: 'p-1',
          productName: 'Widget',
          quantity: 2,
          unitPrice: 100,
          productCost: 60,
          productMolPercentage: null,
          unitType: 'hours',
          supplierQuoteId: 'SQ-LIVE',
          supplierQuoteItemId: 'sqi-live',
          supplierQuoteUnitPrice: 60,
        },
      ],
    });

    render(
      <ClientOffersView {...baseProps} offers={[staleOffer]} supplierQuotes={[supplierQuote]} />,
    );
    fireEvent.click(screen.getByText('O-STALE'));

    // Rendered once per layout (mobile + desktop) — both share the same line state.
    const refreshButtons = await screen.findAllByRole('button', {
      name: 'sales:clientQuotes.staleSupplierData',
    });
    expect(refreshButtons.length).toBeGreaterThan(0);
    fireEvent.click(refreshButtons[0]);

    // Quantity + cost pulled from the supplier item; the affordance disappears once in sync.
    await waitFor(() => {
      expect(
        screen.queryByRole('button', { name: 'sales:clientQuotes.staleSupplierData' }),
      ).toBeNull();
    });
  });
});

describe('<ClientOffersView /> MOL precision (issue #780)', () => {
  test('MOL line input keeps two decimals instead of rounding to one', async () => {
    const twoDecimalMolOffer = buildOffer({
      id: 'O-MOL',
      items: [
        {
          id: 'item-mol',
          offerId: 'O-MOL',
          productId: 'p-1',
          productName: 'Widget',
          quantity: 1,
          unitPrice: 100,
          productCost: 50,
          productMolPercentage: 12.34,
          unitType: 'unit',
        },
      ],
    });

    render(<ClientOffersView {...baseProps} offers={[twoDecimalMolOffer]} />);
    fireEvent.click(screen.getByText('O-MOL'));
    await screen.findByRole('dialog');

    // formatDecimals={2}: the MOL inputs (mobile + desktop layouts) show 12,34, not the
    // pre-fix rounded 12,3 that silently dropped the second decimal.
    expect(screen.queryAllByDisplayValue('12,34').length).toBeGreaterThan(0);
    expect(screen.queryAllByDisplayValue('12,3')).toHaveLength(0);

    const salePriceInput = screen.getAllByLabelText(
      'crm:internalListing.salePrice',
    )[0] as HTMLInputElement;
    const molInput = screen.getAllByLabelText('sales:clientQuotes.molLabel')[0] as HTMLInputElement;
    fireEvent.focus(salePriceInput);
    fireEvent.change(salePriceInput, { target: { value: '80' } });
    await waitFor(() => expect(molInput.value).toBe('37,50'));
    fireEvent.change(salePriceInput, { target: { value: '40' } });
    await waitFor(() => expect(molInput.value).toBe('-25,00'));
    expect(molInput.checkValidity()).toBe(true);
  });
});

describe('<ClientOffersView /> editable revenue', () => {
  test('back-solves net revenue through duration and line discount while preserving cost', async () => {
    const revenueOffer = buildOffer({
      id: 'O-REVENUE',
      items: [
        {
          ...acmeDraft.items[0],
          offerId: 'O-REVENUE',
          quantity: 2,
          durationMonths: 3,
          discount: 20,
          productCost: 60,
          unitPrice: 100,
          productMolPercentage: 40,
        },
      ],
    });
    render(<ClientOffersView {...baseProps} offers={[revenueOffer]} />);

    fireEvent.click(screen.getByText('O-REVENUE'));
    const dialog = await screen.findByRole('dialog');
    const revenueInput = within(dialog).getAllByLabelText(
      'sales:clientQuotes.revenue',
    )[0] as HTMLInputElement;
    const salePriceInput = within(dialog).getAllByLabelText(
      'crm:internalListing.salePrice',
    )[0] as HTMLInputElement;
    const costInput = within(dialog).getAllByLabelText(
      'crm:internalListing.cost',
    )[0] as HTMLInputElement;
    const quantityInput = within(dialog).getAllByLabelText(
      'sales:clientOffers.qty',
    )[0] as HTMLInputElement;
    const molInput = within(dialog).getAllByLabelText(
      'sales:clientQuotes.molLabel',
    )[0] as HTMLInputElement;

    expect(revenueInput).not.toBeDisabled();
    expect(revenueInput).toHaveValue('480,00');
    fireEvent.focus(revenueInput);
    fireEvent.change(revenueInput, { target: { value: '720' } });

    await waitFor(() => {
      expect(salePriceInput).toHaveValue('150,00');
      expect(molInput).toHaveValue('60,00');
      expect(costInput).toHaveValue('60,00');
      expect(within(dialog).getAllByText('360,00 EUR').length).toBeGreaterThan(0);
    });

    fireEvent.change(revenueInput, { target: { value: '7000' } });
    fireEvent.blur(revenueInput);
    expect(revenueInput).toHaveValue('7.000,00');
    expect(salePriceInput).toHaveValue('1.458,33');
    expect(costInput).toHaveValue('60,00');
    expect(molInput).toHaveValue('95,89');
    expect(within(dialog).getAllByText('6.640,00 EUR').length).toBeGreaterThan(0);

    fireEvent.change(quantityInput, { target: { value: '2,754' } });
    expect(quantityInput).toHaveValue('2,75');

    fireEvent.change(quantityInput, { target: { value: '' } });
    expect(revenueInput).toBeDisabled();
  });
});

describe('<ClientOffersView /> line discounts', () => {
  test('leaves added-line discounts empty and does not inject zero into the payload', async () => {
    const onUpdateOffer = mock((_id: string, _updates: Partial<ClientOffer>) => Promise.resolve());
    render(<ClientOffersView {...baseProps} offers={[acmeDraft]} onUpdateOffer={onUpdateOffer} />);

    fireEvent.click(screen.getByText('O-ACME-DRAFT'));
    const dialog = await screen.findByRole('dialog');
    fireEvent.keyDown(screen.getByText('common:buttons.add'), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'sales:clientOffers.addItem' }));

    const lineDiscountInputs = within(dialog)
      .getAllByRole('textbox', { name: 'common:labels.discount' })
      .filter((input): input is HTMLInputElement => input instanceof HTMLInputElement);
    expect(lineDiscountInputs.length).toBeGreaterThan(1);
    expect(lineDiscountInputs.every((input) => input.value === '')).toBe(true);

    const quantityInputs = within(dialog)
      .getAllByRole('textbox', { name: 'sales:clientOffers.qty' })
      .filter((input): input is HTMLInputElement => input instanceof HTMLInputElement);
    const blankQuantity = quantityInputs.find((input) => input.value === '');
    expect(blankQuantity).toBeDefined();
    expect(blankQuantity).toHaveAttribute('placeholder', '0,00');
    fireEvent.change(blankQuantity as HTMLInputElement, { target: { value: '1' } });

    fireEvent.click(within(dialog).getByRole('button', { name: 'common:buttons.update' }));
    await waitFor(() => expect(onUpdateOffer).toHaveBeenCalledTimes(1));
    expect(onUpdateOffer.mock.calls[0][1].items?.map((item) => item.discount)).toEqual([
      undefined,
      undefined,
    ]);
  });

  test('edits a supplier-linked line discount, shows net values, and submits it', async () => {
    const onUpdateOffer = mock((_id: string, _updates: Partial<ClientOffer>) => Promise.resolve());
    const supplierLinkedOffer = buildOffer({
      id: 'O-SUPPLIER-LINE-DISCOUNT',
      items: [
        {
          ...acmeDraft.items[0],
          offerId: 'O-SUPPLIER-LINE-DISCOUNT',
          supplierQuoteId: 'SQ-1',
          supplierQuoteItemId: 'SQI-1',
          supplierQuoteUnitPrice: 50,
        },
      ],
    });
    render(
      <ClientOffersView
        {...baseProps}
        offers={[supplierLinkedOffer]}
        onUpdateOffer={onUpdateOffer}
      />,
    );

    fireEvent.click(screen.getByText('O-SUPPLIER-LINE-DISCOUNT'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getAllByText('common:labels.discount').length).toBeGreaterThan(0);

    const lineDiscountInputs = within(dialog)
      .getAllByRole('textbox', { name: 'common:labels.discount' })
      .filter((input): input is HTMLInputElement => input instanceof HTMLInputElement);
    expect(lineDiscountInputs.length).toBeGreaterThan(0);
    fireEvent.change(lineDiscountInputs[0], { target: { value: '150' } });
    expect(lineDiscountInputs[0]).toHaveValue('100,00');
    const revenueInputs = within(dialog)
      .getAllByRole('textbox', { name: 'sales:clientQuotes.revenue' })
      .filter((input): input is HTMLInputElement => input instanceof HTMLInputElement);
    expect(revenueInputs.length).toBeGreaterThan(0);
    expect(revenueInputs.every((input) => input.disabled)).toBe(true);
    fireEvent.change(lineDiscountInputs[0], { target: { value: '10' } });
    expect(revenueInputs.every((input) => !input.disabled)).toBe(true);
    expect(revenueInputs.some((input) => input.value === '90,00')).toBe(true);
    expect(within(dialog).getAllByText('40,00 EUR').length).toBeGreaterThan(0);

    fireEvent.click(within(dialog).getByRole('button', { name: 'common:buttons.update' }));
    await waitFor(() => expect(onUpdateOffer).toHaveBeenCalledTimes(1));
    expect(onUpdateOffer.mock.calls[0][1].items?.[0].discount).toBe(10);
    expect(onUpdateOffer.mock.calls[0][1]).not.toHaveProperty('status');
  });

  test('keeps the line discount visible but disabled on terminal offers', async () => {
    render(<ClientOffersView {...baseProps} offers={[terminalAccepted]} />);
    fireEvent.click(screen.getByText('O-ACME-ACCEPTED'));
    const dialog = await screen.findByRole('dialog');

    const lineDiscountInputs = within(dialog)
      .getAllByRole('textbox', { name: 'common:labels.discount' })
      .filter((input): input is HTMLInputElement => input instanceof HTMLInputElement);
    expect(lineDiscountInputs.length).toBeGreaterThan(0);
    expect(lineDiscountInputs.every((input) => input.disabled)).toBe(true);
    const revenueInputs = within(dialog)
      .getAllByRole('textbox', { name: 'sales:clientQuotes.revenue' })
      .filter((input): input is HTMLInputElement => input instanceof HTMLInputElement);
    expect(revenueInputs.length).toBeGreaterThan(0);
    expect(revenueInputs.every((input) => input.disabled)).toBe(true);
  });
});

describe('<ClientOffersView /> line-item delete confirmation', () => {
  const openEditor = async () => {
    render(<ClientOffersView {...baseProps} offers={[acmeDraft]} />);
    fireEvent.click(screen.getByText('O-ACME-DRAFT'));
    return screen.findByRole('dialog');
  };

  test('confirms before removing a product line and removes it only after confirming', async () => {
    const dialog = await openEditor();
    const rowDeletes = rowDeleteButtons(dialog);
    expect(rowDeletes.length).toBeGreaterThan(0);

    fireEvent.click(await openRowDeleteButton(dialog));
    const confirmUi = await screen.findByTestId('line-delete-confirm');
    expect(within(confirmUi).getByTestId('line-delete-title')).toHaveTextContent(
      'sales:clientOffers.removeProductTitle',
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

describe('<ClientOffersView /> expired-offer handling (issue #779)', () => {
  const expiredOffer = (over: Partial<ClientOffer> = {}): ClientOffer =>
    buildOffer({
      id: 'O-EXPIRED',
      status: 'sent',
      // The server marks an expired offer via effectiveStatus; the view trusts it (it
      // short-circuits the date math) so the row/modal go into the expired
      // read-only-except-date mode. The default prefilled date is FUTURE so the extend-submit
      // passes its past-date validation.
      effectiveStatus: 'expired',
      expirationDate: '2999-12-31',
      ...over,
    });

  test('the status badge renders the translated expired label', () => {
    render(
      <ClientOffersView
        {...baseProps}
        offers={[buildOffer({ id: 'O-PAST', status: 'sent', expirationDate: '2000-01-01' })]}
      />,
    );
    // No effectiveStatus on the fixture → exercises the shared-model fallback derivation too.
    expect(screen.getAllByText('sales:clientOffers.statusExpired').length).toBeGreaterThan(0);
  });

  test('status action buttons are disabled on an expired sent offer', async () => {
    // Row actions live behind the StandardTable overflow menu ("table.rowActions").
    const user = userEvent.setup();
    const onUpdateOffer = mock(() => Promise.resolve());
    render(
      <ClientOffersView
        {...baseProps}
        offers={[buildOffer({ id: 'O-PAST', status: 'sent', expirationDate: '2000-01-01' })]}
        onUpdateOffer={onUpdateOffer}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'table.rowActions' }));

    // Scaduto freezes transitions; the server would 409 — the UI must not offer a dead end.
    const acceptIcon = document.querySelector('.fa-check');
    expect(acceptIcon).not.toBeNull();
    expect(acceptIcon?.closest('button')).toBeDisabled();
    const denyIcon = document.querySelector('.fa-xmark');
    expect(denyIcon).not.toBeNull();
    expect(denyIcon?.closest('button')).toBeDisabled();
    const revertButton = screen.getByRole('menuitem', {
      name: 'sales:clientOffers.revertToDraft',
    });
    expect(revertButton).toBeDisabled();
    await user.click(revertButton);
    expect(onUpdateOffer).not.toHaveBeenCalled();
  });

  test('submitting an expired offer extends ONLY the expiration date', async () => {
    const onUpdateOffer = mock((_id: string, _updates: Partial<ClientOffer>) => Promise.resolve());
    render(
      <ClientOffersView {...baseProps} offers={[expiredOffer()]} onUpdateOffer={onUpdateOffer} />,
    );

    // Expired rows stay openable — the modal is where the expiration gets extended (#779).
    fireEvent.click(screen.getByText('O-EXPIRED'));
    const submit = await screen.findByRole('button', { name: 'common:buttons.update' });
    expect(submit).toBeEnabled();
    const form = submit.closest('form');
    expect(form).not.toBeNull();
    fireEvent.submit(form as HTMLFormElement);

    await waitFor(() => expect(onUpdateOffer).toHaveBeenCalledTimes(1));
    const [id, payload] = onUpdateOffer.mock.calls[0];
    expect(id).toBe('O-EXPIRED');
    // Only the expiration date is sent — the form is otherwise read-only and the server
    // rejects content edits on an expired offer.
    expect(Object.keys(payload as object)).toEqual(['updatedAt', 'expirationDate']);
  });

  test('submitting with a still-past expiration date is rejected client-side', async () => {
    const onUpdateOffer = mock((_id: string, _updates: Partial<ClientOffer>) => Promise.resolve());
    render(
      <ClientOffersView
        {...baseProps}
        offers={[expiredOffer({ expirationDate: '2000-01-01' })]}
        onUpdateOffer={onUpdateOffer}
      />,
    );

    fireEvent.click(screen.getByText('O-EXPIRED'));
    const submit = await screen.findByRole('button', { name: 'common:buttons.update' });
    const form = submit.closest('form');
    expect(form).not.toBeNull();
    fireEvent.submit(form as HTMLFormElement);

    // The still-past date cannot revalidate the offer — rejected with a toast, no API call.
    expect(onUpdateOffer).not.toHaveBeenCalled();
  });

  test('the delete action is disabled on an expired draft offer', async () => {
    const user = userEvent.setup();
    render(
      <ClientOffersView
        {...baseProps}
        offers={[buildOffer({ id: 'O-PAST', status: 'draft', expirationDate: '2000-01-01' })]}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'table.rowActions' }));

    // Mirrors the quotes view: expired documents cannot be deleted, only revalidated.
    const trashIcon = document.querySelector('.fa-trash-can');
    expect(trashIcon).not.toBeNull();
    expect(trashIcon?.closest('button')).toBeDisabled();
  });

  test('the status filter offers an Expired option that isolates expired rows', async () => {
    const user = userEvent.setup();
    render(
      <ClientOffersView
        {...baseProps}
        offers={[
          buildOffer({ id: 'O-PAST', status: 'sent', expirationDate: '2000-01-01' }),
          buildOffer({ id: 'O-VALID', status: 'sent', expirationDate: '2999-12-31' }),
        ]}
      />,
    );

    await user.click(
      screen.getByRole('button', { name: 'table.filters sales:clientOffers.statusColumn' }),
    );
    // The filter is built from the DERIVED status, so expired rows get their own option
    // instead of hiding under the stored Sent value (#779).
    await user.click(
      await screen.findByRole('menuitemcheckbox', { name: 'sales:clientOffers.statusExpired' }),
    );

    expect(screen.getByText('O-PAST')).toBeInTheDocument();
    expect(screen.queryByText('O-VALID')).toBeNull();
  });

  test('a valid sent offer stays fully read-only — no submit button, date field disabled', async () => {
    render(
      <ClientOffersView
        {...baseProps}
        offers={[buildOffer({ id: 'O-SENT', status: 'sent', expirationDate: '2999-12-31' })]}
      />,
    );

    fireEvent.click(await screen.findByText('O-SENT'));
    await screen.findByRole('button', { name: 'common:buttons.cancel' });
    // The extend-only submit path is for EXPIRED offers; exposing it on valid sent offers let a
    // no-op "Update" click write needless version snapshots and audit rows.
    expect(screen.queryByRole('button', { name: 'common:buttons.update' })).toBeNull();
    expect(document.getElementById('client-offer-expiration-date')).toBeDisabled();
  });

  test('a stale save keeps the notes and the original timestamp for a retry', async () => {
    const onUpdateOffer = mock(async (_id: string, _updates: Partial<ClientOffer>) => {
      throw Object.assign(new Error('Conflict'), { errorCode: 'stale_offer' });
    });
    render(<ClientOffersView {...baseProps} offers={[acmeDraft]} onUpdateOffer={onUpdateOffer} />);
    fireEvent.click(await screen.findByText(acmeDraft.id));
    const dialog = await screen.findByRole('dialog');
    const notes = dialog.querySelector('#client-offer-notes') as HTMLTextAreaElement;
    fireEvent.change(notes, { target: { value: 'my notes' } });
    const save = within(dialog).getByRole('button', { name: 'common:buttons.update' });
    for (const count of [1, 2]) {
      fireEvent.click(save);
      await waitFor(() => expect(onUpdateOffer).toHaveBeenCalledTimes(count));
      expect(onUpdateOffer.mock.calls[count - 1][1]).toMatchObject({
        updatedAt: acmeDraft.updatedAt,
        notes: 'my notes',
      });
      expect(notes).toBeInTheDocument();
      expect(notes).toHaveValue('my notes');
    }
  });

  test('shows an enabled restore-to-draft button next to the read-only badge for sent offers', async () => {
    const user = userEvent.setup();
    const onUpdateOffer = mock(() => Promise.resolve());
    render(
      <ClientOffersView
        {...baseProps}
        offers={[buildOffer({ id: 'O-SENT', status: 'sent', expirationDate: '2999-12-31' })]}
        onUpdateOffer={onUpdateOffer}
      />,
    );

    fireEvent.click(await screen.findByText('O-SENT'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('sales:clientOffers.readOnlyStatus')).toBeTruthy();
    const restore = within(dialog).getByTestId('client-offer-modal-restore-draft');
    expect(restore).not.toBeDisabled();
    await user.hover(restore);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'sales:clientOffers.revertToDraftTooltip',
    );

    await user.click(restore);
    await waitFor(() =>
      expect(onUpdateOffer).toHaveBeenCalledWith(
        'O-SENT',
        {
          updatedAt: globexSent.updatedAt,
          status: 'draft',
        },
        expect.objectContaining({ key: expect.any(String) }),
      ),
    );
    await waitFor(() => {
      expect(within(dialog).queryByTestId('client-offer-modal-restore-draft')).toBeNull();
      expect(within(dialog).queryByText('sales:clientOffers.readOnlyStatus')).toBeNull();
      expect(within(dialog).getByText('sales:clientOffers.editOffer')).toBeTruthy();
    });
  });

  test('disables modal restore-to-draft for terminal offers without elevated role', async () => {
    render(
      <ClientOffersView
        {...baseProps}
        offers={[terminalAccepted]}
        canRevertTerminalStatus={false}
      />,
    );

    fireEvent.click(await screen.findByText('O-ACME-ACCEPTED'));
    const dialog = await screen.findByRole('dialog');
    const restore = within(dialog).getByTestId('client-offer-modal-restore-draft');
    expect(restore).toBeDisabled();
  });

  test('disables modal restore-to-draft when a linked sale order exists', async () => {
    render(
      <ClientOffersView
        {...baseProps}
        offers={[terminalAccepted]}
        offerIdsWithOrders={new Set([terminalAccepted.id])}
        canRevertTerminalStatus
        onRevertOfferToDraft={() => {}}
      />,
    );

    fireEvent.click(await screen.findByText('O-ACME-ACCEPTED'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByTestId('client-offer-modal-restore-draft')).toBeDisabled();
  });

  test('opens the confirm dialog from the modal restore button for terminal offers', async () => {
    const user = userEvent.setup();
    const onRevertOfferToDraft = mock(() => Promise.resolve());
    render(
      <ClientOffersView
        {...baseProps}
        offers={[terminalAccepted]}
        canRevertTerminalStatus
        onRevertOfferToDraft={onRevertOfferToDraft}
      />,
    );

    fireEvent.click(await screen.findByText('O-ACME-ACCEPTED'));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByTestId('client-offer-modal-restore-draft'));
    expect(screen.getByText('sales:clientOffers.revertToDraftTitle')).toBeInTheDocument();
  });
});

describe('<ClientOffersView /> paginated item validation', () => {
  test('blocks a quantity missing on a row outside the first page', async () => {
    const offerId = 'O-PAGED-VALIDATION';
    const items = Array.from({ length: 6 }, (_, index): ClientOffer['items'][number] => ({
      id: `paged-offer-item-${index + 1}`,
      offerId,
      productId: `product-${index + 1}`,
      productName: `Product ${index + 1}`,
      quantity: index === 5 ? Number.NaN : 1,
      unitPrice: 100,
      productCost: 50,
      productMolPercentage: 50,
      unitType: 'unit',
    }));
    const onUpdateOffer = mock((_id: string, _updates: Partial<ClientOffer>) => {});

    render(
      <ClientOffersView
        {...baseProps}
        offers={[buildOffer({ id: offerId, items })]}
        onUpdateOffer={onUpdateOffer}
      />,
    );
    fireEvent.click(screen.getByText(offerId));

    expect(await screen.findByText('1 / 2')).toBeInTheDocument();
    const submit = screen.getByRole<HTMLButtonElement>('button', { name: 'common:buttons.update' });
    expect(submit).toBeEnabled();
    expect(submit.type).toBe('submit');
    if (!submit.form) throw new Error('Update must submit the offer form');
    fireEvent.submit(submit.form);

    expect(
      await screen.findByText('common:validation.positiveQuantityRequired'),
    ).toBeInTheDocument();
    expect(onUpdateOffer).not.toHaveBeenCalled();
  });
});

describe('<ClientOffersView /> legacy day costs', () => {
  test('shows the effective daily cost for a product-backed legacy line', async () => {
    const offer = buildOffer({
      id: 'O-LEGACY-DAY-COST',
      items: [
        {
          ...buildOffer({}).items[0],
          id: 'legacy-day-line',
          offerId: 'O-LEGACY-DAY-COST',
          unitType: 'days',
          productCost: 50,
          unitPrice: 500,
          pricingSemanticsVersion: 1,
        },
      ],
    });

    render(<ClientOffersView {...baseProps} offers={[offer]} />);
    fireEvent.click(screen.getByText('O-LEGACY-DAY-COST'));
    const dialog = await screen.findByRole('dialog');

    expect(within(dialog).getByLabelText('crm:internalListing.cost')).toHaveValue('400,00');
  });
});

describe('<ClientOffersView /> localized line amounts', () => {
  test('formats line cost, margin, and revenue with Italian separators', async () => {
    const offerId = 'O-LOCALE-AMOUNTS';
    const offer = buildOffer({
      id: offerId,
      items: [
        {
          ...buildOffer({}).items[0],
          id: 'locale-offer-line',
          offerId,
          quantity: 1,
          unitPrice: 2000,
          productCost: 1234.5,
          productMolPercentage: 38.275,
        },
      ],
    });

    render(<ClientOffersView {...baseProps} offers={[offer]} />);
    fireEvent.click(screen.getByText(offerId));

    await waitFor(() => expect(screen.getAllByText('1.234,50 EUR').length).toBeGreaterThan(0));
    const marginValues = screen.getAllByText('765,50 EUR');
    expect(marginValues.length).toBeGreaterThan(0);
    expect(
      marginValues.some((value) => value.closest('td')?.className.includes('text-emerald-600')),
    ).toBe(true);
    expect(screen.getAllByText('2.000,00 EUR').length).toBeGreaterThan(0);
  });
});

describe('offer draft ownership', () => {
  const save = () => fireEvent.click(screen.getByRole('button', { name: 'common:buttons.update' }));
  const notes = () => document.getElementById('client-offer-notes') as HTMLTextAreaElement;
  test('keeps edits during save and resubmits with the returned version', async () => {
    const pending = Promise.withResolvers<ClientOffer>();
    const update = mock((_id: string, _data: Partial<ClientOffer>) => pending.promise);
    render(<ClientOffersView {...baseProps} onUpdateOffer={update} />);
    fireEvent.click(screen.getByText(acmeDraft.id));
    save();
    expect(update).toHaveBeenCalledTimes(1);
    expect(notes()).toBeEnabled();
    fireEvent.change(notes(), { target: { value: 'still editing' } });
    await act(async () => pending.resolve({ ...acmeDraft, updatedAt: acmeDraft.updatedAt + 1 }));
    expect(notes()).toHaveValue('still editing');
    save();
    expect(update.mock.calls[1][1]).toMatchObject({
      updatedAt: acmeDraft.updatedAt + 1,
      notes: 'still editing',
    });
  });
  for (const action of ['save', 'return to draft']) {
    test('ignores a late ' + action + ' after switching offers', async () => {
      const pending = Promise.withResolvers<ClientOffer>();
      const first = action === 'save' ? acmeDraft : globexSent;
      const other = buildOffer({ id: 'O-OTHER' });
      const update = mock(() => pending.promise);
      render(<ClientOffersView {...baseProps} offers={[first, other]} onUpdateOffer={update} />);
      fireEvent.click(screen.getByText(first.id));
      if (action === 'save') save();
      else fireEvent.click(screen.getByTestId('client-offer-modal-restore-draft'));
      expect(update).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByRole('button', { name: 'common:buttons.cancel' }));
      fireEvent.click(screen.getByText(other.id));
      fireEvent.change(notes(), { target: { value: 'other draft' } });
      await act(async () => pending.resolve({ ...first, status: 'draft' }));
      expect(document.getElementById('client-offer-code')).toHaveValue(other.id);
      expect(notes()).toHaveValue('other draft');
    });
  }
});

test('returns to the working draft after a read-only offer preview', async () => {
  const source = acmeDraft;
  const update = mock(async () => source);
  const { clientOffersApi: api } = await import('../../../services/api/clientOffers');
  const row = {
    id: 'rev-a',
    revisionCode: 'REV1',
    revisionNumber: 1,
    createdAt: 1,
    title: null,
    createdByUserId: null,
    createdByUserName: null,
  };
  const list = spyOn(api, 'listRevisions').mockResolvedValue([
    { ...row, id: 'rev-b', revisionCode: 'REV2', revisionNumber: 2 },
    row,
  ]);
  const get = spyOn(api, 'getRevision').mockResolvedValue({
    ...row,
    snapshot: { schemaVersion: 1, offer: source, items: source.items },
  });
  try {
    render(<ClientOffersView {...baseProps} offers={[source]} onUpdateOffer={update} />);
    fireEvent.click(screen.getByText(source.id));
    const notes = document.getElementById('client-offer-notes') as HTMLTextAreaElement;
    fireEvent.change(notes, { target: { value: 'draft notes' } });
    fireEvent.click(await screen.findByRole('radio', { name: 'REV1' }));
    await waitFor(() => expect(notes).toBeDisabled());
    fireEvent.click(screen.getByText('clientOffers.revisionHistory.backToCurrent'));
    expect(notes).toBeEnabled();
    expect(notes).toHaveValue('draft notes');
  } finally {
    list.mockRestore();
    get.mockRestore();
  }
});

test('retains a pending package switch on an offer', async () => {
  const source = acmeDraft;
  const items = source.items.map((item) => ({
    ...item,
    packageGroup: { instanceId: 'group-1', name: 'Workshop', collapsed: true },
  }));
  const grouped = { ...source, items };
  const pending = Promise.withResolvers<ClientOffer>();
  const update = mock((_id: string, _patch: Partial<ClientOffer>) => pending.promise);
  render(<ClientOffersView {...baseProps} offers={[grouped]} onUpdateOffer={update} />);
  fireEvent.click(screen.getByText(source.id));
  const save = () => fireEvent.click(screen.getByRole('button', { name: 'common:buttons.update' }));
  save();
  expect(update).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('switch'));
  await act(async () => pending.resolve({ ...grouped, updatedAt: source.updatedAt + 1 }));
  expect(screen.queryByRole('dialog')).not.toBeNull();
  save();
  expect(update.mock.calls[1][1].items?.[0].packageGroup?.collapsed).toBe(false);
});
