import { expect, mock } from 'bun:test';
import { fireEvent, screen, within } from '@testing-library/react';
import { installI18nMock } from '../../helpers/i18n';
import { reactTest as test } from '../../helpers/reactTest';
import { render, renderWithActions } from '../../helpers/render';

installI18nMock();
const { PackageLines, PackagePicker } = await import('../../../components/sales/PackageLines');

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
  expect(dialog.queryByText(/Private component|76|CSV|crm:packages.print/)).toBeNull();
});

test('a package grant alone does not grant catalog pricing or insertion', () => {
  renderWithActions('catalog.internal_listing.view_packages')(<PackagePicker onAdd={() => {}} />);
  expect(screen.queryByText('crm:packages.add')).toBeNull();
  renderWithActions(
    'catalog.internal_listing.view_packages',
    'catalog.internal_listing.view',
  )(<PackagePicker onAdd={() => {}} />);
  expect(screen.getByText('crm:packages.add')).toBeTruthy();
});
