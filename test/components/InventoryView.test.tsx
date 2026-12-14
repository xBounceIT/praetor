import { afterEach, expect, spyOn } from 'bun:test';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AssetDirectory, Asset, Subscription } from '../../services/api/inventory';
import { installI18nMock } from '../helpers/i18n';
import { reactTest as test } from '../helpers/reactTest';
import { render } from '../helpers/render';

installI18nMock();
const { inventoryApi } = await import('../../services/api/inventory');
const { newItem } = await import('../../utils/inventory');
const InventoryView = (await import('../../components/inventory/InventoryView')).default;
afterEach(() => {
  localStorage.clear();
});

test('the standard type filter reaches later pages and flags and alerts have separate cells', async () => {
  const directory: AssetDirectory = {
    assets: [],
    people: [{ id: 'u', name: 'Example User', flagIds: ['f'], enabled: true }],
    catalog: [
      { id: 'pc', name: 'PC', active: true, kind: 'type', version: 1 },
      { id: 'sim', name: 'SIM', active: true, kind: 'type', version: 1 },
      { id: 'f', name: 'VPN', active: true, kind: 'flag', version: 1 },
    ],
  };
  const asset = newItem('inventory/personal', directory) as Asset;
  directory.assets = Array.from({ length: 12 }, (_, index) => ({
    ...asset,
    id: String(index),
    code: 'device-' + index,
    type: index === 11 ? 'sim' : 'pc',
    userId: 'u',
    warrantyUntil: '2000-01-01',
  }));
  const request = spyOn(inventoryApi, 'assets').mockResolvedValue(directory);
  try {
    render(
      <InventoryView
        view="inventory/personal"
        permissions={['inventory.assets.view']}
        currency="EUR"
      />,
    );
    await screen.findByText('device-0');
    expect(screen.queryByText('device-11')).toBeNull();
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(screen.queryByText('newAsset')).toBeNull();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'table.filters type' }));
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'SIM' }));
    await user.keyboard('{Escape}');
    const row = await screen.findByRole('row', { name: /device-11/ });
    const cells = within(row)
      .getAllByRole('cell')
      .map((cell) => cell.textContent);
    expect(cells).toContain('Example User');
    expect(cells).toContain('VPN');
    expect(cells).toContain('expired');
    expect(screen.queryByText('device-0')).toBeNull();
  } finally {
    request.mockRestore();
  }
});

test('the default subscription filter can be cleared without changing active costs', async () => {
  const sub = newItem('inventory/subscriptions', {
    catalog: [],
    people: [],
    assets: [],
  }) as Subscription;
  const request = spyOn(inventoryApi, 'subscriptions').mockResolvedValue([
    { ...sub, id: 'one', product: 'Cloud', supplier: 'Studio', amount: 60 },
    { ...sub, id: 'two', product: 'Old', supplier: 'Office', amount: 7, active: false },
  ]);
  try {
    render(
      <InventoryView
        view="inventory/subscriptions"
        permissions={['inventory.subscriptions.view']}
        currency="EUR"
      />,
    );
    const row = await screen.findByRole('row', { name: /Cloud/ });
    expect(within(row).getByText('Studio').closest('td')).not.toBe(
      within(row).getByText('Cloud').closest('td'),
    );
    expect(screen.queryByText('Old')).toBeNull();
    expect(screen.queryByText('flagColumn')).toBeNull();
    await userEvent.setup().click(screen.getByRole('button', { name: 'table.clearFilters' }));
    await screen.findByText('Old');
    expect(screen.queryByText(/67[.,]00/)).toBeNull();
  } finally {
    request.mockRestore();
  }
});
