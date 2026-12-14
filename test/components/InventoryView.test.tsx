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

test('personal access loads just current assignments and selected flags, even with unrelated write permissions', async () => {
  localStorage.setItem(
    'praetor_table_filters_inventory_own',
    JSON.stringify({ code: ['OTHER-DEVICE'] }),
  );
  const request = spyOn(inventoryApi, 'ownAssets').mockResolvedValue({
    assets: [
      {
        id: 'a',
        code: 'MY-PC',
        type: 'pc',
        typeName: 'PC',
        model: 'Orbit',
        brand: null,
        serial: null,
        effectiveOn: '2026-05-15',
        warrantyUntil: null,
      },
    ],
    flags: [
      { id: 'f', name: 'Access', active: true },
      { id: 'old', name: 'Archive', active: false },
    ],
  });
  const register = spyOn(inventoryApi, 'assets').mockResolvedValue({
    assets: [],
    catalog: [],
    people: [],
  });
  try {
    render(
      <InventoryView
        view="inventory/personal"
        permissions={[
          'inventory.own_assets.view',
          'inventory.assets.create',
          'inventory.assets.update',
          'inventory.catalog.update',
        ]}
        currency="EUR"
      />,
    );
    await screen.findByText('MY-PC');
    expect(screen.getByText('Access')).toBeTruthy();
    expect(screen.getByText('Archive · inactiveOption')).toBeTruthy();
    for (const key of [
      'newAsset',
      'flags',
      'configuration',
      'history',
      'edit',
      'amount',
      'assignee',
      'assetsCount',
    ]) {
      expect(screen.queryByText(key)).toBeNull();
    }
    expect(screen.queryByRole('switch')).toBeNull();
    expect(register).not.toHaveBeenCalled();
    request.mockResolvedValue({ assets: [], flags: [{ id: 'f', name: 'Access', active: true }] });
    fireEvent.focus(window);
    await screen.findByText('Access');
    expect(screen.queryByText('MY-PC')).toBeNull();
    expect(screen.queryByText(/Archive/)).toBeNull();
  } finally {
    request.mockRestore();
    register.mockRestore();
  }
});

test('a manager sees a single configuration menu and the two direct actions', async () => {
  const directory = spyOn(inventoryApi, 'assets').mockResolvedValue({
    assets: [],
    catalog: [],
    people: [],
  });
  try {
    render(
      <InventoryView
        view="inventory/personal"
        permissions={[
          'inventory.own_assets.view',
          'inventory.assets.view',
          'inventory.catalog.update',
          'inventory.assets.create',
        ]}
        currency="EUR"
      />,
    );
    const user = userEvent.setup();
    const menu = await screen.findByRole('button', { name: 'configuration' });
    for (const name of ['flags', 'newAsset'])
      expect(screen.getByRole('button', { name })).toBeTruthy();
    expect(screen.queryByText('manageFlags')).toBeNull();
    await user.click(menu);
    for (const name of ['manageTypes', 'manageFlags'])
      expect(screen.getByRole('menuitem', { name })).toBeTruthy();
    expect(screen.queryByText('recipients')).toBeNull();
  } finally {
    directory.mockRestore();
  }
});
