import { expect, mock, spyOn } from 'bun:test';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { productPackagesApi } from '../../../services/api/productPackages';
import { productsApi } from '../../../services/api/products';
import { installI18nMock } from '../../helpers/i18n';
import { reactTest as test, settleComponentTasks } from '../../helpers/reactTest';
import { render, renderWithActions } from '../../helpers/render';

installI18nMock();
const { PackageLines, AddLineMenu } = await import('../../../components/sales/PackageLines');

const items = ['a', 'a', 'b'].map((instanceId, i) => ({
  id: String(i),
  packageGroup: { instanceId, name: 'Workshop', collapsed: true },
  quantity: 1,
  unitPrice: 100,
  productCost: 76,
  productName: 'Private component ' + i,
}));
const props = {
  title: 'Products',
  currency: 'EUR',
  document: { id: 'TEST_01', clientName: 'Example' },
  items,
  readOnly: false,
  onChange: mock(() => {}),
};

test('a switch updates only its own instance, even with repeated package names', () => {
  render(<PackageLines {...props} />);
  const switches = screen.getAllByRole('switch');
  expect(switches).toHaveLength(2);
  fireEvent.click(switches[0]);
  expect(props.onChange).toHaveBeenCalledWith(
    items.map((item, index) =>
      index === 2
        ? item
        : {
            ...item,
            packageGroup: { ...item.packageGroup, collapsed: false },
          },
    ),
  );
});

test('read-only customer summary is isolated from internal fields and export rights', async () => {
  render(
    <PackageLines {...props} readOnly invoiceTaxRate={(item) => (item.id === '1' ? 10 : 22)} />,
  );
  expect(screen.getAllByRole('switch').every((s) => s.hasAttribute('disabled'))).toBe(true);
  fireEvent.click(screen.getByText('crm:packages.preview'));
  const dialog = within(await screen.findByRole('dialog'));
  expect(dialog.getByText('Example · TEST_01')).toBeTruthy();
  expect(dialog.getAllByRole('row')).toHaveLength(3);
  expect(dialog.getByText(/crm:packages.total.*354/)).toBeTruthy();
  expect(dialog.queryByText(/crm:packages.rounding/)).toBeNull();
  expect(dialog.queryByText(/Private component|76|CSV|crm:packages.print/)).toBeNull();
});

test('add menu opens only the chosen workflow and checks both package permissions', async () => {
  const add = mock(() => {});
  const menu = (
    <AddLineMenu disabled={false} canViewInternalListing onAddPackage={() => {}} onAddItem={add} />
  );
  const open = () => fireEvent.keyDown(screen.getByText('common:buttons.add'), { key: 'Enter' });
  const limited = renderWithActions('catalog.internal_listing.view_packages')(menu);
  open();
  expect(await screen.findByRole('menuitem')).toBeTruthy();
  expect(screen.queryByText('crm:packages.add')).toBeNull();
  limited.unmount();
  renderWithActions(
    'catalog.internal_listing.view_packages',
    'catalog.internal_listing.view',
  )(menu);
  open();
  expect((await screen.findAllByRole('menuitem')).map((item) => item.textContent)).toEqual([
    'crm:packages.add',
    'sales:clientOffers.addItem',
  ]);
  expect(add).not.toHaveBeenCalled();
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(screen.getByText('sales:clientOffers.addItem'));
  expect(add).toHaveBeenCalledTimes(1);
});

test('expanding the first package reveals its lines instead of the last package', async () => {
  const lines = Array.from({ length: 8 }, (_, index) => ({
    ...items[0],
    id: String(index),
    productName: 'Component ' + index,
    packageGroup: { name: 'Workshop', instanceId: index < 3 ? 'a' : 'b', collapsed: index < 3 },
  }));
  const change = mock((_items: typeof lines) => {});
  const view = (data: typeof lines) => (
    <PackageLines
      {...props}
      items={data}
      onChange={change}
      reorderable
      autoRevealNewRows
      defaultRowsPerPage={5}
      columns={[{ header: 'Component', accessorKey: 'productName' }]}
    />
  );
  const { rerender } = render(view(lines));
  fireEvent.click(screen.getAllByRole('switch')[0]);
  rerender(view(change.mock.calls[0][0]));
  await act(settleComponentTasks);
  expect(screen.queryByText('Component 0')).toBeInTheDocument();
});

test('moves duplicate products across pages without moving hidden package members', async () => {
  const lines = Array.from({ length: 6 }, (_, index) => ({
    id: 'line-' + index,
    productId: 'service',
    productName: 'Consulting',
    unitPrice: 100 + index,
    quantity: 1,
    note: 'Edited ' + index,
    packageGroup: null,
  }));
  const hidden = items.slice(0, 2);
  const original = [...lines.slice(0, 5), ...hidden, lines[5]];
  const changed = mock((_next: typeof original) => {});
  const view = (data: typeof original, readOnly = false) => (
    <PackageLines
      {...props}
      reorderable
      items={data}
      onChange={changed}
      readOnly={readOnly}
      defaultRowsPerPage={5}
    />
  );
  const { rerender } = render(view(original));
  const down = () => screen.getAllByRole('button', { name: 'sales:clientQuotes.moveItemDown' });
  expect(down()).toHaveLength(5);
  fireEvent.click(down()[4]);
  const next = changed.mock.calls[0][0];
  expect(next).toEqual([...lines.slice(0, 4), lines[5], ...hidden, lines[4]]);
  rerender(view(next));
  expect(down()[4].closest('td')?.textContent).toBe('5');
  fireEvent.click(screen.getByText('buttons.next'));
  expect(down()[0].closest('td')?.textContent).toBe('8');
  expect(down()[0].hasAttribute('disabled')).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'sales:clientQuotes.moveItemUp' }));
  expect(changed.mock.calls[1][0]).toEqual(original);
  rerender(view(original, true));
  await act(settleComponentTasks);
  expect(screen.queryByRole('button', { name: 'sales:clientQuotes.moveItemUp' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'sales:clientQuotes.moveItemDown' })).toBeNull();
});

test('position sorts numerically without reordering lines and protects manual moves', async () => {
  const lines = Array.from({ length: 12 }, (_, id) => ({
    id: String(id),
    productName: 'Duplicate',
    quantity: 1,
    unitPrice: 1,
  }));
  const change = mock((_items: typeof lines) => {});
  render(
    <PackageLines
      {...props}
      items={lines}
      reorderable
      onChange={change}
      defaultRowsPerPage={5}
      columns={[{ header: 'Quantity', accessorKey: 'quantity' }]}
    />,
  );
  const header = screen.getByRole('button', { name: '#' });
  const positions = () =>
    Array.from(
      screen.getByRole('table').querySelectorAll('tbody tr td:first-child'),
      (cell) => cell.textContent,
    );
  expect(header.hasAttribute('disabled')).toBe(false);
  fireEvent.click(header);
  await act(settleComponentTasks);
  expect(positions()).toEqual(['12', '11', '10', '9', '8']);
  fireEvent.keyDown(screen.getAllByRole('button', { name: 'sales:clientQuotes.moveItemDown' })[0], {
    key: 'End',
  });
  expect(change).not.toHaveBeenCalled();
  expect(
    screen
      .getAllByRole('button', { name: 'sales:clientQuotes.moveItemDown' })
      .every((btn) => btn.hasAttribute('disabled')),
  ).toBe(true);
  fireEvent.click(header);
  expect(positions()).toEqual(['1', '2', '3', '4', '5']);
  expect(change).not.toHaveBeenCalled();
  fireEvent.click(screen.getAllByRole('button', { name: 'sales:clientQuotes.moveItemDown' })[0]);
  expect(change).toHaveBeenCalledWith([lines[1], lines[0], ...lines.slice(2)]);
  fireEvent.click(screen.getByRole('button', { name: 'Quantity' }));
  expect(
    screen
      .getAllByRole('button', { name: 'sales:clientQuotes.moveItemUp' })
      .every((btn) => btn.hasAttribute('disabled')),
  ).toBe(true);
  expect(change).toHaveBeenCalledTimes(1);
});

test('customer preview shows a signed adjustment only for unreconciled amounts', async () => {
  const lines = items.map((item, index) => ({
    ...item,
    unitPrice: 100.05,
    discount: 10,
    packageGroup: index === 2 ? null : { ...item.packageGroup, collapsed: false },
  }));
  render(<PackageLines {...props} items={lines} />);
  fireEvent.click(screen.getByText('crm:packages.preview'));
  const dialog = within(await screen.findByRole('dialog'));
  expect(dialog.getAllByText(/90[.,]05 EUR/)).toHaveLength(3);
  expect(dialog.getByText(/crm:packages.total.*270[.,]14 EUR/)).toBeTruthy();
  expect(dialog.getByText(/crm:packages.rounding.*-0[.,]01 EUR/)).toBeTruthy();
});

test('identifies long package names and filters by code, including legacy entries without a code', async () => {
  const name = 'Support '.repeat(15);
  const entries = ['Nord', 'Sud', undefined].map((suffix, index) => ({
    id: String(index),
    name: name + (suffix ?? 'Legacy'),
    packageCode: suffix && 'ASS-' + suffix,
    items: [{ productId: 'a' }],
  }));
  const packages = spyOn(productPackagesApi, 'list').mockResolvedValue(entries);
  const products = spyOn(productsApi, 'list').mockResolvedValue([
    {
      id: 'a',
      name: 'Product',
      productCode: 'A',
      costo: 8,
      molPercentage: 20,
      costUnit: 'unit',
      type: 'goods',
    },
  ]);
  try {
    renderWithActions(
      'catalog.internal_listing.view_packages',
      'catalog.internal_listing.view',
    )(
      <AddLineMenu
        disabled={false}
        canViewInternalListing
        onAddPackage={() => {}}
        onAddItem={() => {}}
      />,
    );
    fireEvent.keyDown(screen.getByText('common:buttons.add'), { key: 'Enter' });
    fireEvent.click(await screen.findByText('crm:packages.add'));
    const dialog = within(await screen.findByRole('dialog'));
    expect(await dialog.findByText('ASS-Nord')).toBeVisible();
    expect(dialog.getByRole('button', { name: /common:buttons.add.*Legacy/ })).toBeEnabled();
    fireEvent.change(dialog.getByRole('searchbox'), { target: { value: ' ass-SUD ' } });
    expect(dialog.queryByText('ASS-Nord')).toBeNull();
    expect(dialog.getByText(entries[1].name)).toBeVisible();
    expect(
      dialog.getByRole('button', { name: /common:buttons.add.*ASS-Sud.*Support.*Sud/ }),
    ).toBeEnabled();
  } finally {
    packages.mockRestore();
    products.mockRestore();
  }
});
