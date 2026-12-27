import { afterEach, describe, expect, mock } from 'bun:test';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { productEditBaseline } from '../../../components/catalog/productEditBaseline';
import { PageHeaderOutletContext } from '../../../contexts/PageHeaderOutletContext';
import type {
  InternalProductCategory,
  InternalProductSubcategory,
  InternalProductType,
} from '../../../services/api/products';
import type { Product, ProductPackage } from '../../../types';
import { installI18nMock } from '../../helpers/i18n';
import { reactTest as test } from '../../helpers/reactTest';
import { renderWithActions } from '../../helpers/render';

installI18nMock();
const render = renderWithActions(
  'catalog.internal_listing.view',
  'catalog.internal_listing.create',
  'catalog.internal_listing.update',
  'catalog.internal_listing.delete',
  'catalog.internal_listing.classify',
);

// InternalListingView loads product types / categories on mount; stub the API so
// the view renders without real network calls.
let productTypes: InternalProductType[] = [];
let categories: InternalProductCategory[] = [];
let subcategories: InternalProductSubcategory[] = [];
const listInternalSubcategories = mock(async () => subcategories);

mock.module('../../../services/api', () => ({
  default: {
    products: {
      listProductTypes: () => Promise.resolve(productTypes),
      listInternalCategories: () => Promise.resolve(categories),
      listInternalSubcategories,
    },
  },
}));

let packages: ProductPackage[] = [];
const savePackage = mock(async (draft: ProductPackage, _key: string) => ({
  ...draft,
  id: 'pkg-copy',
}));
mock.module('../../../services/api/productPackages', () => ({
  productPackagesApi: { list: async () => packages, save: savePackage },
}));

const InternalListingView = (await import('../../../components/catalog/InternalListingView'))
  .default;

const buildProduct = (overrides: Partial<Product>): Product => ({
  id: 'prod-1',
  name: 'Solar Panel',
  productCode: 'SP-100',
  costo: 50,
  molPercentage: 20,
  costUnit: 'unit',
  type: 'supply',
  ...overrides,
});

const noop = () => Promise.resolve();
const baseProps = {
  onAddProduct: noop,
  onUpdateProduct: noop,
  onDeleteProduct: () => {},
  currency: 'EUR',
  onCreateProductType: noop,
  onUpdateProductType: noop,
  onDeleteProductType: noop,
  onCreateInternalCategory: noop,
  onUpdateInternalCategory: noop,
  onDeleteInternalCategory: noop,
  onCreateInternalSubcategory: noop,
  onRenameInternalSubcategory: noop,
  onDeleteInternalSubcategory: noop,
};

const products: Product[] = [
  buildProduct({ id: 'prod-1', name: 'Solar Panel', productCode: 'SP-100' }),
  buildProduct({ id: 'prod-2', name: 'Wind Turbine', productCode: 'WT-200' }),
];

afterEach(() => {
  packages = [];
  savePackage.mockClear();
  productTypes = [];
  categories = [];
  subcategories = [];
  listInternalSubcategories.mockClear();
  document.body.style.overflow = '';
  // StandardTable persists saved views / active view per table title; clear so
  // state set in one test can't leak into the next.
  localStorage.clear();
});

// localStorage keys StandardTable derives from the products table title
// (`t('crm:internalListing.title')` -> identity mock -> slugified).
const PRODUCTS_VIEWS_KEY = 'praetor_table_customviews_crm_internallisting_title';
const PRODUCTS_ACTIVE_VIEW_KEY = 'praetor_table_activeview_crm_internallisting_title';

const settleCatalogLoad = async () => {
  await act(async () => {
    await Promise.resolve();
  });
};

describe('<InternalListingView /> product columns', () => {
  const columnIds = () =>
    Array.from(document.querySelectorAll('thead [data-column-header-label]'), (label) =>
      label.getAttribute('data-column-header-label'),
    );

  test('shows the difference between displayed sale price and cost as margin', async () => {
    render(<InternalListingView {...baseProps} products={[buildProduct({ costo: 25.02 })]} />);
    await settleCatalogLoad();
    expect(screen.getByText(/31,28 EUR/)).toBeVisible();
    expect(screen.getByText('6,26 EUR')).toBeVisible();
  });

  test('follows the creation form, with metadata and actions last', async () => {
    const user = userEvent.setup();
    render(<InternalListingView {...baseProps} products={products} />);
    await settleCatalogLoad();
    await user.click(screen.getByRole('button', { name: 'table.columnSettings' }));
    for (const name of ['common:labels.description', 'crm:internalListing.unitOfMeasure']) {
      const option = screen.getByRole('menuitemcheckbox', { name });
      expect(option).toHaveAttribute('aria-checked', 'false');
      await user.click(option);
    }
    await user.keyboard('{Escape}');

    expect(columnIds()).toEqual([
      'name',
      'productCode',
      'description',
      'type',
      'category',
      'subcategory',
      'crm:internalListing.cost',
      'costUnit',
      'molPercentage',
      'salePrice',
      'margin',
      'createdAt',
      'status',
      'actions',
    ]);
  });

  test('keeps the saved order, optional columns and sort when loading a custom view', async () => {
    const view = {
      id: 'by-code',
      name: 'By code',
      columnOrder: ['productCode', 'description', 'name', 'costUnit'],
      hiddenColIds: ['type'],
      sortState: { colId: 'productCode', px: 'desc' },
      filterState: {},
    };
    localStorage.setItem(PRODUCTS_VIEWS_KEY, JSON.stringify([view]));
    localStorage.setItem(PRODUCTS_ACTIVE_VIEW_KEY, view.id);

    render(<InternalListingView {...baseProps} products={products} />);
    await settleCatalogLoad();
    expect(columnIds().slice(0, 4)).toEqual(view.columnOrder);
    expect(columnIds()).not.toContain('type');
    expect(screen.getAllByRole('row')[1]).toHaveTextContent('WT-200');
  });
});

describe('<InternalListingView /> productFilterId', () => {
  test('shows every product when no filter is supplied', async () => {
    render(<InternalListingView {...baseProps} products={products} />);
    await settleCatalogLoad();
    expect(screen.getByText('Solar Panel')).toBeInTheDocument();
    expect(screen.getByText('Wind Turbine')).toBeInTheDocument();
    expect(screen.getAllByLabelText('table.rowActions')).toHaveLength(products.length);
  });

  test("pre-filters the table to the linked product's code (visible Codice column)", async () => {
    render(<InternalListingView {...baseProps} products={products} productFilterId="prod-2" />);
    await settleCatalogLoad();
    // The deep-linked product (resolved to its code) is the only row shown, and
    // the filter lives on the visible "Codice" column so it stays clearable via
    // the native column-filter dropdown.
    expect(screen.getByText('Wind Turbine')).toBeInTheDocument();
    expect(screen.getByText('WT-200')).toBeInTheDocument();
    expect(screen.queryByText('Solar Panel')).not.toBeInTheDocument();
    // The native funnel control for the Codice column is rendered (not hidden).
    expect(
      screen.getByRole('button', { name: /table\.filters .*productCode/i }),
    ).toBeInTheDocument();
  });

  test('falls back to the name column when the linked product has no code', async () => {
    const codeless: Product[] = [
      buildProduct({ id: 'prod-1', name: 'Solar Panel', productCode: 'SP-100' }),
      buildProduct({ id: 'prod-3', name: 'Codeless Widget', productCode: '' }),
    ];
    render(<InternalListingView {...baseProps} products={codeless} productFilterId="prod-3" />);
    await settleCatalogLoad();
    expect(screen.getByText('Codeless Widget')).toBeInTheDocument();
    expect(screen.queryByText('Solar Panel')).not.toBeInTheDocument();
    // The fallback filter must also land on a VISIBLE column (the name column),
    // so it stays clearable via the native funnel — same invariant as above.
    expect(
      screen.getByRole('button', { name: /table\.filters .*labels\.name/i }),
    ).toBeInTheDocument();
  });

  test('overrides a persisted saved table view (deep-link filter wins)', async () => {
    // Regression (PR #766 review): a saved active view that filters to a
    // different product would otherwise overwrite the deep-link filter once
    // views hydrate after mount. The quick-view filter must win.
    localStorage.setItem(
      PRODUCTS_VIEWS_KEY,
      JSON.stringify([
        {
          id: 'saved-1',
          name: 'Only Solar',
          hiddenColIds: [],
          sortState: null,
          filterState: { productCode: ['SP-100'] },
        },
      ]),
    );
    localStorage.setItem(PRODUCTS_ACTIVE_VIEW_KEY, 'saved-1');

    render(<InternalListingView {...baseProps} products={products} productFilterId="prod-2" />);
    await settleCatalogLoad();
    // The deep-linked product (WT-200) wins over the saved view's SP-100 filter.
    expect(screen.getByText('Wind Turbine')).toBeInTheDocument();
    expect(screen.queryByText('Solar Panel')).not.toBeInTheDocument();
  });

  test('keeps the Code filter visible when products load after mount (cold open)', async () => {
    // Regression (PR #766 review): on a cold open `products` is empty on first
    // render, so the id->code filter can't resolve yet. A saved active view that
    // HIDES the Code column must not slip in before the filter materializes, or
    // the native funnel would be hidden and unclearable. suppressSavedView guards
    // this by forcing deep-link mode from the (stable) productFilterId at mount.
    localStorage.setItem(
      PRODUCTS_VIEWS_KEY,
      JSON.stringify([
        {
          id: 'hide-code',
          name: 'No Code',
          hiddenColIds: ['productCode'],
          sortState: null,
          filterState: {},
        },
      ]),
    );
    localStorage.setItem(PRODUCTS_ACTIVE_VIEW_KEY, 'hide-code');

    const { rerender } = render(
      <InternalListingView {...baseProps} products={[]} productFilterId="prod-2" />,
    );
    await settleCatalogLoad();
    // Products arrive asynchronously (App finishes loading them).
    await act(async () => {
      rerender(<InternalListingView {...baseProps} products={products} productFilterId="prod-2" />);
      await Promise.resolve();
    });

    expect(screen.getByText('Wind Turbine')).toBeInTheDocument();
    expect(screen.queryByText('Solar Panel')).not.toBeInTheDocument();
    // The Code column (and its native funnel) stays visible despite the saved
    // view that hid it — the deep-link filter remains clearable.
    expect(
      screen.getByRole('button', { name: /table\.filters .*productCode/i }),
    ).toBeInTheDocument();
  });
});

describe('<InternalListingView /> product types', () => {
  test('uses the same unit for prices and the selectable unit column', async () => {
    productTypes = [
      {
        id: 'type-consulting',
        name: 'consulting',
        costUnit: 'hours',
        productCount: 1,
        categoryCount: 0,
      },
    ];
    const user = userEvent.setup();
    render(
      <InternalListingView
        {...baseProps}
        products={[
          buildProduct({ name: 'Consulting', type: 'consulting', costUnit: 'unit' }),
          buildProduct({ id: 'prod-2', name: 'Legacy part', type: 'removed', costUnit: 'unit' }),
        ]}
      />,
    );
    await settleCatalogLoad();
    const consulting = screen.getByRole('row', { name: /Consulting/ });
    expect(within(consulting).getAllByText(/EUR \/ crm:internalListing.hour/)).toHaveLength(2);

    await user.click(screen.getByRole('button', { name: 'table.columnSettings' }));
    const units = screen.getByRole('menuitemcheckbox', {
      name: 'crm:internalListing.unitOfMeasure',
    });
    expect(units).toHaveAttribute('aria-checked', 'false');
    await user.click(units);
    await user.keyboard('{Escape}');

    expect(
      within(consulting).getByRole('cell', { name: 'crm:internalListing.hour' }),
    ).toBeVisible();
    const legacy = screen.getByRole('row', { name: /Legacy part/ });
    expect(within(legacy).getByRole('cell', { name: 'crm:internalListing.unit' })).toBeVisible();
  });

  test('renders user-managed product types with a generic badge', async () => {
    productTypes = [
      {
        id: 'type-hardware',
        name: 'hardware',
        costUnit: 'unit',
        productCount: 1,
        categoryCount: 0,
      },
    ];

    const { container } = render(
      <InternalListingView
        {...baseProps}
        products={[buildProduct({ name: 'Server Rack', type: 'hardware' })]}
      />,
    );
    await settleCatalogLoad();

    const productTypeBadge = screen
      .getByText('Hardware')
      .closest('[data-standard-table-preserve-style]');
    expect(productTypeBadge).toHaveAttribute('data-slot', 'badge');
    expect(productTypeBadge).not.toHaveAttribute('data-status-badge');
    expect(container.querySelectorAll('[data-status-badge]')).toHaveLength(1);
  });
});

describe('<InternalListingView /> managed catalog values', () => {
  const setupManagedCatalogValues = async (
    overrides: Partial<Parameters<typeof InternalListingView>[0]> = {},
  ) => {
    productTypes = [
      {
        id: 'type-consulting',
        name: 'consulting',
        costUnit: 'hours',
        productCount: 0,
        categoryCount: 0,
      },
      {
        id: 'type-supply',
        name: 'supply',
        costUnit: 'unit',
        productCount: 0,
        categoryCount: 0,
      },
    ];
    categories = [
      {
        id: 'category-governance',
        name: 'Governance',
        type: 'supply',
        costUnit: 'unit',
        productCount: 0,
        hasLinkedProducts: false,
      },
      {
        id: 'category-operations',
        name: 'Operations',
        type: 'supply',
        costUnit: 'unit',
        productCount: 0,
        hasLinkedProducts: false,
      },
    ];
    subcategories = [
      { name: 'Network', productCount: 0, hasLinkedProducts: false },
      { name: 'Security', productCount: 0, hasLinkedProducts: false },
    ];

    const user = userEvent.setup();

    render(<InternalListingView {...baseProps} {...overrides} products={[]} />);
    await act(async () => {
      await Promise.resolve();
    });

    fireEvent.click(screen.getByRole('button', { name: 'crm:internalListing.addProduct' }));

    const typeSelect = await screen.findByRole('combobox');
    await waitFor(() => expect(typeSelect).toHaveTextContent('Consulting'));
    fireEvent.click(typeSelect);
    fireEvent.click(await screen.findByRole('option', { name: 'Supply' }));
    await screen.findByText('Governance');

    const manageButtons = screen.getAllByRole('button', { name: 'common:buttons.manage' });
    expect(manageButtons).toHaveLength(3);

    return { manageButtons, user };
  };

  const openActionsFor = async (name: string) => {
    let actionButton: HTMLElement | null = null;
    await waitFor(() => {
      const row = screen
        .getAllByText(name)
        .map((element) => element.closest('tr'))
        .find((element): element is HTMLTableRowElement => element !== null);
      expect(row).toBeDefined();
      actionButton = within(row as HTMLTableRowElement).getByRole('button', {
        name: 'table.rowActions',
      });
    });
    if (!actionButton) throw new Error('Missing row actions for ' + name);
    fireEvent.pointerDown(actionButton, { button: 0, ctrlKey: false });
  };

  const deleteCurrentValue = async (user: ReturnType<typeof userEvent.setup>) => {
    expect(
      await screen.findByRole('menuitem', { name: 'common:buttons.edit' }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('menuitem', { name: 'common:buttons.delete' }));
  };

  for (const [index, field, max] of [
    [0, 'type', 50],
    [1, 'category', 100],
    [2, 'subcategory', 100],
  ] as const) {
    test(`locks the ${field} editor until its save settles`, async () => {
      let finish!: () => void;
      const create = mock(
        () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      );
      const { manageButtons } = await setupManagedCatalogValues({
        onCreateProductType: create,
        onCreateInternalCategory: create,
        onCreateInternalSubcategory: create,
      });
      fireEvent.click(manageButtons[index]);
      const input = await screen.findByPlaceholderText(
        `crm:internalListing.${field}NamePlaceholder`,
      );
      input.focus();
      fireEvent.change(input, { target: { value: 'New entry' } });
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(input.closest('[inert]')).not.toBeNull();
      expect(input).toHaveValue('New entry');
      // Simulate the browser blurring a field when its dialog becomes inert.
      input.blur();
      await act(async () => finish());
      expect(input).toHaveFocus();
      expect(input.closest('[inert]')).toBeNull();
      expect(input).toHaveValue('');
      expect(create).toHaveBeenCalledTimes(1);
    });

    test(`validates ${field} names in Unicode characters before submission`, async () => {
      const create = mock(noop);
      const { manageButtons } = await setupManagedCatalogValues({
        onCreateProductType: create,
        onCreateInternalCategory: create,
        onCreateInternalSubcategory: create,
      });
      fireEvent.click(manageButtons[index]);
      const input = await screen.findByPlaceholderText(
        `crm:internalListing.${field}NamePlaceholder`,
      );
      const name = 'è'.repeat(max - 1) + '𐐀';
      fireEvent.change(input, { target: { value: name + 'à' } });
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(create).not.toHaveBeenCalled();
      expect(screen.getByText('common:validation.maxLength')).toBeVisible();
      fireEvent.change(input, { target: { value: name } });
      fireEvent.keyDown(input, { key: 'Enter' });
      await waitFor(() =>
        expect(create).toHaveBeenCalledWith(
          expect.objectContaining({ name }),
          expect.objectContaining({ key: expect.any(String) }),
        ),
      );
      await waitFor(() => expect(input).toHaveValue(''));
    });
  }

  test('localizes Manage and exposes type edit/delete actions', async () => {
    const onDeleteProductType = mock((_id: string) => Promise.resolve());
    const { manageButtons, user } = await setupManagedCatalogValues({ onDeleteProductType });

    fireEvent.click(manageButtons[0]);
    await openActionsFor('Consulting');
    await deleteCurrentValue(user);
    await waitFor(() =>
      expect(onDeleteProductType).toHaveBeenCalledWith('type-consulting', expect.any(Object)),
    );
  });

  test('exposes category edit/delete actions', async () => {
    const onDeleteInternalCategory = mock((_id: string) => Promise.resolve());
    const { manageButtons, user } = await setupManagedCatalogValues({
      onDeleteInternalCategory,
    });

    fireEvent.click(manageButtons[1]);
    await openActionsFor('Operations');
    await deleteCurrentValue(user);
    await waitFor(() =>
      expect(onDeleteInternalCategory).toHaveBeenCalledWith(
        'category-operations',
        expect.any(Object),
      ),
    );
  });

  test('exposes subcategory edit/delete actions', async () => {
    const onDeleteInternalSubcategory = mock((_name: string, _type: string, _category: string) =>
      Promise.resolve(),
    );
    const { manageButtons, user } = await setupManagedCatalogValues({
      onDeleteInternalSubcategory,
    });

    fireEvent.click(manageButtons[2]);
    await openActionsFor('Security');
    await deleteCurrentValue(user);
    await waitFor(() =>
      expect(onDeleteInternalSubcategory).toHaveBeenCalledWith(
        'Security',
        'supply',
        'Governance',
        expect.any(Object),
      ),
    );
  });
});

test('catalog uses page line tabs, one action row, and the selected breadcrumb', async () => {
  const user = userEvent.setup();
  const setPageTab = mock((_label: string | undefined) => {});
  const { unmount } = renderWithActions(
    'catalog.internal_listing.view',
    'catalog.internal_listing.view_packages',
    'catalog.internal_listing.add_package',
    'catalog.internal_listing.create',
  )(
    <PageHeaderOutletContext.Provider value={{ title: null, details: null, setPageTab }}>
      <InternalListingView {...baseProps} products={products} />
    </PageHeaderOutletContext.Provider>,
  );
  await settleCatalogLoad();
  const tabs = screen.getByRole('tablist');
  expect(tabs).toHaveAttribute('data-variant', 'line');
  const row = tabs.closest('[data-slot="page-action-row"]');
  if (!row) throw new Error('Missing shared page action row');
  expect(
    within(row as HTMLElement).getByText('crm:internalListing.addProduct'),
  ).toBeInTheDocument();
  expect(setPageTab).toHaveBeenLastCalledWith('crm:packages.products');
  await user.click(screen.getByRole('tab', { name: 'crm:packages.title' }));
  expect(screen.getByRole('tab', { name: 'crm:packages.title' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  expect(screen.queryByRole('searchbox', { name: 'crm:packages.search' })).toBeNull();
  await user.click(within(row as HTMLElement).getByText('crm:packages.create'));
  const dialog = within(await screen.findByRole('dialog'));
  const notes = dialog.getByLabelText('common:labels.notes');
  expect(notes).toHaveValue('');
  expect(notes).not.toBeRequired();
  await user.click(dialog.getByText('common:buttons.cancel'));
  expect(document.querySelectorAll('[data-slot="page-action-row"]')).toHaveLength(1);
  expect(setPageTab).toHaveBeenLastCalledWith('crm:packages.title');
  await user.click(screen.getByRole('tab', { name: 'crm:packages.products' }));
  expect(setPageTab).toHaveBeenLastCalledWith('crm:packages.products');
  unmount();
  expect(setPageTab).toHaveBeenLastCalledWith(undefined);
});

describe('catalog row cloning', () => {
  const view = 'catalog.internal_listing.view';
  const create = 'catalog.internal_listing.create';
  const viewPackages = 'catalog.internal_listing.view_packages';
  const addPackage = 'catalog.internal_listing.add_package';
  const openClone = async (label: string) => {
    fireEvent.contextMenu(screen.getByText(label), { clientX: 120, clientY: 100 });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'crm:internalListing.clone' }));
    return within(await screen.findByRole('dialog'));
  };
  const showPackages = async () => {
    await userEvent.setup().click(screen.getByRole('tab', { name: 'crm:packages.title' }));
    await screen.findByText('Solar kit');
  };

  test('clearing a product cost requires a value but explicit zero is valid', async () => {
    const onAddProduct = mock(noop);
    render(<InternalListingView {...baseProps} products={products} onAddProduct={onAddProduct} />);
    await settleCatalogLoad();
    const dialog = await openClone('Solar Panel');
    const cost = dialog.getByDisplayValue('50,00');
    const save = dialog.getByText('crm:internalListing.saveProduct');
    fireEvent.focus(cost);
    fireEvent.change(cost, { target: { value: '' } });
    fireEvent.blur(cost);
    fireEvent.click(save);
    expect(onAddProduct).not.toHaveBeenCalled();
    expect(dialog.getByText('common:validation.costRequired')).toBeVisible();
    expect(cost).toHaveValue('');
    fireEvent.focus(cost);
    fireEvent.change(cost, { target: { value: '0' } });
    fireEvent.blur(cost);
    fireEvent.click(save);
    await settleCatalogLoad();
    expect(onAddProduct).toHaveBeenCalledWith(
      expect.objectContaining({ costo: 0 }),
      expect.any(Object),
    );
  });

  test('uses stored cents for the preview and rejects MOL rounding to either endpoint', async () => {
    const onAddProduct = mock(noop);
    render(<InternalListingView {...baseProps} products={products} onAddProduct={onAddProduct} />);
    await settleCatalogLoad();
    const dialog = await openClone('Solar Panel');
    const change = (input: HTMLElement, value: string) => {
      fireEvent.focus(input);
      fireEvent.change(input, { target: { value } });
      fireEvent.blur(input);
    };
    const mol = dialog.getByDisplayValue('20,00');
    const cost = dialog.getByDisplayValue('50,00');
    change(cost, '10000000000000');
    fireEvent.click(dialog.getByText('crm:internalListing.saveProduct'));
    expect(dialog.getByText('common:validation.maxValue')).toBeVisible();
    expect(onAddProduct).not.toHaveBeenCalled();
    change(cost, '25,02');
    expect(dialog.getByText('31,28 EUR')).toBeVisible();
    expect(dialog.getByText('6,26 EUR')).toBeVisible();
    change(cost, '25,135');
    change(mol, '98');
    expect(dialog.getByText('1.257,00 EUR')).toBeVisible();
    expect(dialog.getByText('1.231,86 EUR')).toBeVisible();
    for (const value of ['99,999', '0,001']) {
      change(mol, value);
      fireEvent.click(dialog.getByText('crm:internalListing.saveProduct'));
      expect(dialog.getByText('common:validation.molPercentageRange')).toBeVisible();
      expect(onAddProduct).not.toHaveBeenCalled();
    }
    change(mol, '99');
    fireEvent.click(dialog.getByText('crm:internalListing.saveProduct'));
    await settleCatalogLoad();
    expect(onAddProduct).toHaveBeenCalledWith(
      expect.objectContaining({ costo: 25.14, molPercentage: 99 }),
      expect.objectContaining({ key: expect.any(String) }),
    );
  });

  test('product names preserve 255 Unicode code points and keep overflow in the draft', async () => {
    const onUpdateProduct = mock(noop);
    const source = buildProduct({ version: 'observed' });
    render(
      <InternalListingView {...baseProps} products={[source]} onUpdateProduct={onUpdateProduct} />,
    );
    await settleCatalogLoad();
    fireEvent.click(screen.getByText(source.name));
    const dialog = within(await screen.findByRole('dialog'));
    const field = dialog.getByDisplayValue(source.name);
    const save = dialog.getByText('crm:internalListing.updateProduct');
    const name = '🧰' + 'è'.repeat(254);
    expect(field).not.toHaveAttribute('maxlength');
    fireEvent.change(field, { target: { value: name + 'x' } });
    expect(field).toHaveValue(name + 'x');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(dialog.getByText('common:validation.maxLength')).toBeVisible();
    expect(save).toBeDisabled();
    const form = field.closest('form');
    if (!form) throw new Error('Missing product form');
    fireEvent.submit(form);
    expect(onUpdateProduct).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: name } });
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await settleCatalogLoad();
    expect(onUpdateProduct).toHaveBeenCalledWith(
      source.id,
      { name },
      expect.objectContaining({ expectedVersion: 'observed', key: expect.any(String) }),
    );
  });

  test('description edits omit the classification that may have been renamed elsewhere', async () => {
    const onUpdateProduct = mock(noop);
    const source = buildProduct({
      category: 'Energy',
      subcategory: 'Solar',
      description: 'Old',
      version: 'observed',
    });
    render(
      <InternalListingView {...baseProps} products={[source]} onUpdateProduct={onUpdateProduct} />,
    );
    await settleCatalogLoad();
    fireEvent.click(screen.getByText(source.name));
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.change(dialog.getByDisplayValue('Old'), { target: { value: 'New' } });
    fireEvent.click(dialog.getByText('crm:internalListing.updateProduct'));
    await settleCatalogLoad();
    expect(onUpdateProduct).toHaveBeenCalledWith(
      source.id,
      { description: 'New' },
      expect.objectContaining({ expectedVersion: 'observed' }),
    );
  });

  test('a supplier copy retains external classification and pricing without an internal subcategory lookup', async () => {
    productTypes = [
      { id: 'type-supply', name: 'supply', costUnit: 'unit', productCount: 1, categoryCount: 0 },
    ];
    const source = buildProduct({
      productCode: 'DM-SUP-FW',
      supplierName: 'Private supplier',
      description: 'Firewall details',
      category: 'Security',
      subcategory: 'Network',
      supplierId: 'supplier-3',
      costUnit: 'days',
      costo: 1400,
      molPercentage: 22,
    });
    const onAddProduct = mock(async (_product: Partial<Product>, _intent?: unknown) => {});
    render(<InternalListingView {...baseProps} products={[source]} onAddProduct={onAddProduct} />);
    await settleCatalogLoad();
    const row = screen.getByRole('row', { name: /DM-SUP-FW/ });
    expect(within(row).getAllByText(/EUR \/ crm:internalListing.days/)).toHaveLength(2);
    const dialog = await openClone(source.name);
    expect(dialog.queryByText('Private supplier')).toBeNull();
    fireEvent.click(dialog.getByText('crm:internalListing.saveProduct'));
    await settleCatalogLoad();
    expect(onAddProduct).toHaveBeenCalledTimes(1);
    expect(onAddProduct.mock.calls[0]?.[0]).toEqual({
      name: 'Solar Panel (common:buttons.copy)',
      description: 'Firewall details',
      type: 'supply',
      productCode: 'DM-SUP-FW-COPY',
      category: 'Security',
      subcategory: 'Network',
      supplierId: 'supplier-3',
      costUnit: 'days',
      costo: 1400,
      molPercentage: 22,
    });
    expect(listInternalSubcategories).not.toHaveBeenCalled();
  });

  test('a creator can cancel, change and save a product copy without copying metadata or updating the source', async () => {
    categories = [
      {
        id: 'energy',
        name: 'Energy',
        type: 'supply',
        costUnit: 'unit',
        productCount: 1,
        hasLinkedProducts: true,
      },
    ];
    const source = buildProduct({
      description: 'Panel details',
      category: 'Energy',
      subcategory: 'Solar',
      createdAt: 123,
      isDisabled: true,
    });
    const onAddProduct = mock(async (_product: Partial<Product>, _intent?: unknown) => {});
    const onUpdateProduct = mock(async () => {});
    renderWithActions(
      view,
      create,
    )(
      <InternalListingView
        {...baseProps}
        products={[
          source,
          buildProduct({ id: 'another', name: 'Other', productCode: 'SP-100-COPY' }),
        ]}
        onAddProduct={onAddProduct}
        onUpdateProduct={onUpdateProduct}
      />,
    );
    await settleCatalogLoad();
    const first = await openClone(source.name);
    expect(first.getByText('crm:internalListing.addProductTitle')).toBeVisible();
    expect(first.getByDisplayValue('Panel details')).toBeVisible();
    expect(listInternalSubcategories).toHaveBeenCalledWith('supply', 'Energy');
    fireEvent.click(first.getByText('common:buttons.cancel'));
    expect(onAddProduct).not.toHaveBeenCalled();
    const dialog = await openClone(source.name);
    const name = dialog.getByDisplayValue('Solar Panel (common:buttons.copy)');
    fireEvent.change(name, { target: { value: 'New panel' } });
    fireEvent.click(dialog.getByText('crm:internalListing.saveProduct'));
    await settleCatalogLoad();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onAddProduct.mock.calls).toEqual([
      [
        {
          name: 'New panel',
          productCode: 'SP-100-COPY-2',
          description: 'Panel details',
          type: 'supply',
          category: 'Energy',
          subcategory: 'Solar',
          costo: 50,
          molPercentage: 20,
        },
        expect.objectContaining({ key: expect.any(String) }),
      ],
    ]);
    expect(onUpdateProduct).not.toHaveBeenCalled();
    expect(screen.getByText(source.name)).toBeVisible();
  });

  test('adds one searchable product per row, excludes selected links and releases removed ones', async () => {
    const user = userEvent.setup();
    renderWithActions(
      view,
      viewPackages,
      addPackage,
    )(<InternalListingView {...baseProps} products={products} />);
    await settleCatalogLoad();
    await user.click(screen.getByRole('tab', { name: 'crm:packages.title' }));
    await user.click(screen.getByText('crm:packages.create'));
    const dialog = within(await screen.findByRole('dialog'));
    const add = dialog.getByText('crm:packages.addProduct');
    const save = dialog.getByText('common:buttons.save');
    fireEvent.change(dialog.getByLabelText(/crm:packages.name/), {
      target: { value: 'Green kit' },
    });
    expect(save).toBeDisabled();
    expect(dialog.queryByText('crm:packages.choose')).toBeNull();
    await user.click(add);
    expect(add).toBeDisabled();
    const trigger = dialog.getByText('crm:packages.choose').closest('button');
    await user.keyboard('{Enter}');
    await user.click(await screen.findByRole('option', { name: /Solar Panel/ }));
    expect(trigger?.isConnected).toBe(true);
    await waitFor(() => expect(document.activeElement === trigger).toBe(true));
    expect(save).toBeDisabled();
    const code = dialog.getByLabelText(/crm:packages.code/);
    expect(code).toBeRequired();
    expect(code).toHaveAttribute('maxlength', '50');
    const notes = dialog.getByLabelText('common:labels.notes');
    expect(code.compareDocumentPosition(notes) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      notes.compareDocumentPosition(dialog.getByRole('table')) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    fireEvent.change(code, { target: { value: 'A B' } });
    expect(dialog.getByText('common:validation.productCodeInvalid')).toBeVisible();
    expect(save).toBeDisabled();
    fireEvent.change(code, { target: { value: 'GREEN-KIT_1' } });
    expect(save).toBeEnabled();
    await user.click(add);
    expect(save).toBeDisabled();
    await user.click(dialog.getByText('crm:packages.choose'));
    expect(screen.queryByRole('option', { name: /Solar Panel/ })).toBeNull();
    await user.click(await screen.findByRole('option', { name: /Wind Turbine/ }));
    expect(add).toBeDisabled();
    await user.click(dialog.getByRole('button', { name: 'common:buttons.delete Solar Panel' }));
    await user.click(add);
    await user.click(dialog.getByText('crm:packages.choose'));
    await user.click(await screen.findByRole('option', { name: /Solar Panel/ }));
    await user.click(save);
    expect(savePackage).toHaveBeenCalledWith(
      {
        id: '',
        name: 'Green kit',
        packageCode: 'GREEN-KIT_1',
        items: [{ productId: 'prod-2' }, { productId: 'prod-1' }],
      },
      expect.any(String),
    );
  });

  test('the package editor paginates its product table and focuses an appended row on page two', async () => {
    const user = userEvent.setup();
    const catalog = Array.from({ length: 7 }, (_, i) =>
      buildProduct({
        id: 'part-' + i,
        productCode: 'KIT-00' + i,
        name: 'Part ' + i,
      }),
    );
    const items = catalog.slice(0, 5).map(({ id }) => ({ productId: id }));
    packages = [{ id: 'kit', name: 'Solar kit', items }];
    renderWithActions(
      view,
      viewPackages,
      'catalog.internal_listing.edit_package',
    )(<InternalListingView {...baseProps} products={catalog} />);
    await settleCatalogLoad();
    await showPackages();
    await user.click(screen.getByText('Solar kit'));
    const dialog = within(await screen.findByRole('dialog'));
    const table = within(dialog.getByRole('table'));
    expect(
      table.getByRole('button', { name: 'table.filters common:labels.product' }),
    ).toBeVisible();
    expect(
      table.getByRole('button', { name: 'table.filters crm:internalListing.productCode' }),
    ).toBeVisible();
    expect(dialog.queryByRole('searchbox')).toBeNull();
    const add = dialog.getByText('crm:packages.addProduct');
    await user.click(add);
    expect(await dialog.findByText('2 / 2')).toBeVisible();
    expect(dialog.getByText('crm:packages.choose').closest('button')).toHaveFocus();
    await user.click(dialog.getByText('crm:packages.choose'));
    await user.click(await screen.findByRole('option', { name: /Part 5/ }));
    expect(table.getByText('KIT-005')).toBeVisible();
    await user.click(dialog.getByText('buttons.previous'));
    expect(table.getByText('KIT-000')).toBeVisible();
    expect(table.queryByText('KIT-005')).toBeNull();
    await user.click(dialog.getByText('buttons.next'));
    await user.click(dialog.getByRole('button', { name: 'common:buttons.delete Part 5' }));
    expect(await dialog.findByText('1 / 1')).toBeVisible();
    expect(table.getByText('KIT-004')).toBeVisible();
    await waitFor(() => expect(add).toHaveFocus());

    await user.click(
      table.getByRole('button', { name: 'table.filters crm:internalListing.productCode' }),
    );
    const search = await screen.findByRole('searchbox', {
      name: 'table.search crm:internalListing.productCode',
    });
    await user.type(search, '003');
    await user.click(screen.getByRole('menuitemcheckbox', { name: 'KIT-003' }));
    await user.keyboard('{Escape}');
    expect(table.getByText('KIT-003')).toBeVisible();
    expect(table.queryByText('KIT-004')).toBeNull();

    await user.click(add);
    expect(dialog.getByText('crm:packages.choose').closest('button')).toHaveFocus();
    await user.click(dialog.getByText('crm:packages.choose'));
    expect(screen.queryByRole('option', { name: /Part 0/ })).toBeNull();
    await user.click(await screen.findByRole('option', { name: /Part 6/ }));
    expect(table.queryByText('KIT-006')).toBeNull();
    await waitFor(() => expect(document.activeElement === add).toBe(true));
    await user.click(dialog.getByRole('button', { name: 'common:buttons.delete Part 3' }));
    await user.click(dialog.getByText('common:buttons.save'));
    expect(savePackage).toHaveBeenCalledWith(
      {
        id: 'kit',
        name: 'Solar kit',
        items: [...items.slice(0, 3), items[4], { productId: 'part-6' }],
      },
      expect.any(String),
    );
  });

  test('only package creation is needed for an independent copy of ordered product links', async () => {
    const items = [{ productId: 'prod-2' }, { productId: 'prod-1' }];
    packages = [
      { id: 'pkg1', name: 'Solar kit', packageCode: 'PV-01', notes: 'Internal only', items },
    ];
    const onAddProduct = mock(async () => {});
    renderWithActions(
      view,
      viewPackages,
      addPackage,
    )(<InternalListingView {...baseProps} products={products} onAddProduct={onAddProduct} />);
    await settleCatalogLoad();
    expect(screen.queryByLabelText('table.rowActions')).toBeNull();
    await showPackages();
    expect(screen.getByText('PV-01')).toBeVisible();
    const first = await openClone('Solar kit');
    fireEvent.change(first.getByLabelText('common:labels.notes'), { target: { value: 'Discard' } });
    fireEvent.click(first.getByRole('button', { name: 'common:buttons.delete Solar Panel' }));
    fireEvent.click(first.getByText('common:buttons.cancel'));
    expect(savePackage).not.toHaveBeenCalled();
    const dialog = await openClone('Solar kit');
    const notes = dialog.getByLabelText('common:labels.notes');
    expect(notes).toHaveValue('Internal only');
    const code = dialog.getByLabelText(/crm:packages.code/);
    expect(code).toHaveValue('PV-01-COPY');
    fireEvent.change(code, { target: { value: ' PV-01 ' } });
    expect(dialog.getByText('common:validation.productCodeUnique')).toBeVisible();
    expect(dialog.getByText('common:buttons.save')).toBeDisabled();
    fireEvent.change(code, { target: { value: 'PV-01-COPY' } });
    fireEvent.change(notes, { target: { value: 'New copy' } });
    expect(dialog.queryByRole('spinbutton')).toBeNull();
    expect(dialog.queryByText('crm:packages.quantity')).toBeNull();
    expect(dialog.getByRole('button', { name: 'common:buttons.delete Solar Panel' })).toBeVisible();
    fireEvent.click(dialog.getByRole('button', { name: 'common:buttons.delete Wind Turbine' }));
    fireEvent.click(dialog.getByText('common:buttons.save'));
    await screen.findByText('Solar kit (common:buttons.copy)');
    expect(savePackage.mock.calls).toEqual([
      [
        {
          id: '',
          name: 'Solar kit (common:buttons.copy)',
          packageCode: 'PV-01-COPY',
          notes: 'New copy',
          items: [items[1]],
        },
        expect.any(String),
      ],
    ]);
    expect(items).toEqual([{ productId: 'prod-2' }, { productId: 'prod-1' }]);
    expect(packages[0].notes).toBe('Internal only');
    expect(screen.getByText('Solar kit')).toBeVisible();
    expect(onAddProduct).not.toHaveBeenCalled();
  });

  test('package fields preserve Unicode at the API limits and block overflow without clipping', async () => {
    const source = { id: 'kit', name: 'Solar kit', items: [{ productId: 'prod-1' }] };
    packages = [source];
    renderWithActions(
      view,
      viewPackages,
      'catalog.internal_listing.edit_package',
    )(<InternalListingView {...baseProps} products={products} />);
    await settleCatalogLoad();
    await showPackages();
    fireEvent.click(screen.getByText(source.name));
    const dialog = within(await screen.findByRole('dialog'));
    const save = dialog.getByText('common:buttons.save');
    const name = 'è'.repeat(149) + '🧰';
    const notes = '🧰'.repeat(2000);
    for (const [field, value] of [
      [dialog.getByLabelText(/crm:packages.name/), name],
      [dialog.getByLabelText('common:labels.notes'), notes],
    ] as const) {
      expect(field).not.toHaveAttribute('maxlength');
      fireEvent.change(field, { target: { value: value + 'x' } });
      expect(field).toHaveValue(value + 'x');
      expect(field).toHaveAttribute('aria-invalid', 'true');
      expect(dialog.getByText('common:validation.maxLength')).toBeVisible();
      expect(save).toBeDisabled();
      fireEvent.click(save);
      expect(savePackage).not.toHaveBeenCalled();
      fireEvent.change(field, { target: { value } });
      expect(save).toBeEnabled();
    }
    await userEvent.setup().click(save);
    expect(savePackage).toHaveBeenCalledWith({ ...source, name, notes }, expect.any(String));
  });

  test('editing a legacy package keeps the note on failure and locks it while saving', async () => {
    const source = {
      id: 'legacy',
      name: 'Solar kit',
      items: [{ productId: 'prod-1' }],
    };
    packages = [source];
    renderWithActions(
      view,
      viewPackages,
      'catalog.internal_listing.edit_package',
    )(<InternalListingView {...baseProps} products={products} />);
    await settleCatalogLoad();
    await showPackages();
    fireEvent.click(screen.getByText('Solar kit'));
    const dialog = within(await screen.findByRole('dialog'));
    const notes = dialog.getByLabelText('common:labels.notes');
    expect(notes).toHaveValue('');
    expect(dialog.getByLabelText(/crm:packages.code/)).not.toBeRequired();
    fireEvent.change(notes, { target: { value: 'Keep my draft' } });
    let reject!: (reason: Error) => void;
    savePackage.mockImplementationOnce(
      () =>
        new Promise((_resolve, fail) => {
          reject = fail;
        }),
    );
    fireEvent.click(dialog.getByText('common:buttons.save'));
    expect(savePackage).toHaveBeenCalledWith(
      { ...source, notes: 'Keep my draft' },
      expect.any(String),
    );
    expect(notes).toBeDisabled();
    await act(async () => reject(new Error('Save failed')));
    expect(notes).toBeEnabled();
    expect(notes).toHaveValue('Keep my draft');
    fireEvent.click(dialog.getByText('common:buttons.save'));
    expect(savePackage.mock.calls[1][1]).toBe(savePackage.mock.calls[0][1]);
    await screen.findByText('Keep my draft');
  });

  test('requires unavailable products to be removed from a package copy', async () => {
    packages = [
      {
        id: 'pkg1',
        name: 'Solar kit',
        items: [{ productId: 'prod-1' }, { productId: 'missing' }, { productId: 'prod-2' }],
      },
    ];
    renderWithActions(
      view,
      viewPackages,
      addPackage,
    )(
      <InternalListingView
        {...baseProps}
        products={[buildProduct({ isDisabled: true }), products[1]]}
      />,
    );
    await showPackages();
    const dialog = await openClone('Solar kit');
    const save = dialog.getByText('common:buttons.save');
    expect(save).toBeDisabled();
    expect(dialog.getByText('crm:packages.invalid')).toBeVisible();
    fireEvent.click(dialog.getByRole('button', { name: 'common:buttons.delete missing' }));
    expect(save).toBeDisabled();
    fireEvent.click(dialog.getByRole('button', { name: 'common:buttons.delete Solar Panel' }));
    expect(save).toBeDisabled();
    fireEvent.change(dialog.getByLabelText(/crm:packages.code/), { target: { value: 'NEW' } });
    expect(save).toBeEnabled();
    expect(savePackage).not.toHaveBeenCalled();
    expect(packages[0].items).toHaveLength(3);
  });

  test('create grants cannot expose catalog data without view permission', async () => {
    const { container } = renderWithActions(
      create,
      viewPackages,
      addPackage,
    )(<InternalListingView {...baseProps} products={products} />);
    await settleCatalogLoad();
    expect(container).toBeEmptyDOMElement();
  });

  test('a rejected create keeps the draft open, with repeated saves blocked in flight', async () => {
    let reject!: (reason: Error) => void;
    const pending = new Promise<void>((_resolve, fail) => {
      reject = fail;
    });
    const onAddProduct = mock(() => pending);
    renderWithActions(
      view,
      create,
    )(<InternalListingView {...baseProps} products={products} onAddProduct={onAddProduct} />);
    await settleCatalogLoad();
    const dialog = await openClone('Solar Panel');
    const save = dialog.getByText('crm:internalListing.saveProduct');
    const code = dialog.getByDisplayValue('SP-100-COPY');
    code.focus();
    fireEvent.click(save);
    expect(code.closest('[inert]')).not.toBeNull();
    code.blur();
    expect(save).toBeDisabled();
    fireEvent.click(save);
    expect(onAddProduct).toHaveBeenCalledTimes(1);
    await act(async () => reject(new Error('Product code must be unique')));
    expect(dialog.getByText('common:validation.productCodeUnique')).toBeVisible();
    expect(code.closest('[inert]')).toBeNull();
    expect(code).toHaveFocus();
    expect(save).toBeEnabled();
    expect(dialog.getByDisplayValue('SP-100-COPY')).toBeVisible();
  });

  test('edit rights alone never offer cloning in either row menu', async () => {
    packages = [{ id: 'pkg1', name: 'Solar kit', items: [{ productId: 'prod-1' }] }];
    renderWithActions(
      view,
      viewPackages,
      'catalog.internal_listing.update',
      'catalog.internal_listing.edit_package',
    )(<InternalListingView {...baseProps} products={products} />);
    await settleCatalogLoad();
    for (const label of ['Solar Panel', 'Solar kit']) {
      if (label === 'Solar kit') await showPackages();
      fireEvent.contextMenu(screen.getByText(label));
      const menu = await screen.findByRole('menu');
      expect(within(menu).queryByText('crm:internalListing.clone')).toBeNull();
      fireEvent.keyDown(menu, { key: 'Escape' });
    }
  });
});

test('local classification propagation advances only an exact product baseline', () => {
  const original = buildProduct({ version: 'before', category: 'Energy', subcategory: 'Solar' });
  const predicted = {
    ...original,
    category: 'Electricity',
    subcategory: 'PV',
    type: 'days',
    costUnit: 'days' as const,
  };
  const fresh = { ...predicted, version: 'after' };
  expect(productEditBaseline(original, predicted, [fresh])).toBe(fresh);
  expect(productEditBaseline(original, null, [fresh])).toBe(original);
  for (const change of [
    { description: 'concurrent' },
    { costo: original.costo + 1 },
    { subcategory: 'Other' },
    { isDisabled: true },
  ]) {
    expect(productEditBaseline(original, predicted, [{ ...fresh, ...change }])).toBe(original);
  }
});
