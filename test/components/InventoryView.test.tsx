import { afterEach, expect, mock, setSystemTime, spyOn } from 'bun:test';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CurrentUserIdProvider } from '../../contexts/CurrentUserContext';
import en from '../../locales/en/inventory.json';
import it from '../../locales/it/inventory.json';
import type { AssetDirectory, Asset, Subscription } from '../../services/api/inventory';
import { getLocalDateString } from '../../utils/date';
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

for (const [view, permission, method] of [
  ['inventory/personal', 'inventory.assets.view', 'assets'],
  ['inventory/internal', 'inventory.assets.view', 'assets'],
  ['inventory/subscriptions', 'inventory.subscriptions.view', 'subscriptions'],
  ['inventory/personal', 'inventory.own_assets.view', 'ownAssets'],
] as const) {
  test(`${view} (${method}) shows the module spinner until the initial request fails`, async () => {
    const pending = Promise.withResolvers<never>();
    const request = spyOn(inventoryApi, method).mockReturnValue(pending.promise);
    try {
      render(<InventoryView view={view} permissions={[permission]} currency="EUR" />);
      const label = screen.getByText('common:states.loading');
      expect(document.querySelector('.fa-circle-notch.fa-spin')).toBeInTheDocument();
      await act(async () => pending.reject(new Error('unavailable')));
      expect(label).not.toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent('loadError');
      expect(screen.getByRole('button', { name: 'retry' })).toBeEnabled();
    } finally {
      request.mockRestore();
    }
  });
}

test('the standard type filter reaches later pages and flags and alerts have separate cells', async () => {
  const directory: AssetDirectory = {
    assets: [],
    people: [{ id: 'u', name: 'Example User', flagIds: ['f'], enabled: true }],
    catalog: [
      { id: 'pc', name: 'PC', active: true, kind: 'type', scope: 'personal', version: 1 },
      { id: 'sim', name: 'SIM', active: true, kind: 'type', scope: 'personal', version: 1 },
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
    // AutoFit also renders off-page values in a hidden measurement sample.
    const table = within(await screen.findByRole('table'));
    await table.findByText('device-0');
    expect(table.queryByText('device-11')).toBeNull();
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(screen.queryByText('newAsset')).toBeNull();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'table.filters type' }));
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'SIM' }));
    await user.keyboard('{Escape}');
    const row = await table.findByRole('row', { name: /device-11/ });
    const cells = within(row)
      .getAllByRole('cell')
      .map((cell) => cell.textContent);
    expect(cells).toContain('Example User');
    expect(cells).toContain('VPN');
    expect(cells).toContain('expired');
    // The summary covers the entire register, even when the table shows one match.
    expect(screen.getByText('assetsCount').parentElement?.textContent).toContain('12');
    expect(screen.getByText('outdated').parentElement?.textContent).toContain('12');
    expect(table.queryByText('device-0')).toBeNull();
  } finally {
    request.mockRestore();
  }
});

test('Flag uses the same AutoFit and manual minimums as the equally short Tipo header', async () => {
  const load = spyOn(inventoryApi, 'assets').mockResolvedValue({
    assets: [],
    people: [],
    catalog: [],
  });
  const t = (key: keyof typeof it) => it[key] ?? key;
  const i18n = { language: 'it' };
  mock.module('react-i18next', () => ({ useTranslation: () => ({ t, i18n }) }));
  try {
    render(
      <InventoryView
        view="inventory/personal"
        permissions={['inventory.assets.view']}
        currency="EUR"
      />,
    );
    const table = await screen.findByRole('table');
    const flags = within(table).getByText(it.flagColumn).closest('th');
    const type = within(table).getByText(it.type).closest('th');
    if (!flags || !type) throw new Error('Missing asset column headers');
    const columns = table.querySelectorAll('col');
    expect(columns[flags.cellIndex].style.width).toBe(columns[type.cellIndex].style.width);

    await userEvent.setup().click(screen.getByLabelText('table.autoFitColumns'));
    expect(flags.style.minWidth).not.toBe('');
    expect(flags.style.minWidth).toBe(type.style.minWidth);
  } finally {
    load.mockRestore();
    installI18nMock();
  }
});

test('subscription alerts and the selected filter roll over together on return after midnight', async () => {
  const sub = newItem('inventory/subscriptions', {
    catalog: [],
    people: [],
    assets: [],
  }) as Subscription;
  const request = spyOn(inventoryApi, 'subscriptions').mockResolvedValue([
    { ...sub, id: '1', product: 'Yesterday', expiresOn: '2026-03-28' },
    { ...sub, id: '2', product: 'Today', expiresOn: '2026-03-29' },
    { ...sub, id: '3', product: 'Tomorrow', expiresOn: '2026-03-30' },
  ]);
  try {
    setSystemTime(new Date(2026, 2, 29, 23, 55));
    render(
      <InventoryView
        view="inventory/subscriptions"
        permissions={['inventory.subscriptions.view']}
        currency="EUR"
      />,
    );
    const table = within(await screen.findByRole('table'));
    expect(
      within(await table.findByRole('row', { name: /Today/ })).getByText('soon'),
    ).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'table.filters alerts' }));
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'expired' }));
    await user.keyboard('{Escape}');
    expect(table.queryByText('Today')).toBeNull();
    setSystemTime(new Date(2026, 2, 30, 0, 1));
    fireEvent.focus(window);
    expect(
      within(await table.findByRole('row', { name: /Today/ })).getByText('expired'),
    ).toBeInTheDocument();
    expect(table.queryByText('Tomorrow')).toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
  } finally {
    setSystemTime();
    request.mockRestore();
  }
});

test('subscription cells follow the language change without reloading the data', async () => {
  const sub = newItem('inventory/subscriptions', {
    catalog: [],
    people: [],
    assets: [],
  }) as Subscription;
  const request = spyOn(inventoryApi, 'subscriptions').mockResolvedValue([
    { ...sub, id: 'one', product: 'Cloud' },
    { ...sub, id: 'two', product: 'Other' },
  ]);
  const view = () => (
    <InventoryView
      view="inventory/subscriptions"
      permissions={['inventory.subscriptions.view']}
      currency="EUR"
    />
  );
  try {
    const { rerender } = render(view());
    const row = await screen.findByRole('row', { name: /Cloud/ });
    const keys = ['monthly', 'none', 'active', 'ongoing'];
    for (const key of keys) expect(within(row).getByText(key)).toBeInTheDocument();

    const user = userEvent.setup();
    for (const [header, label] of [
      ['product', 'Cloud'],
      ['billingFrequency', 'monthly'],
      ['type', 'ongoing'],
      ['alerts', 'none'],
    ]) {
      await user.click(screen.getByRole('button', { name: 'table.filters ' + header }));
      fireEvent.click(screen.getByRole('menuitemcheckbox', { name: label }));
      await user.keyboard('{Escape}');
    }
    expect(screen.queryByRole('row', { name: /Other/ })).toBeNull();
    const t = (key: string) => 'it-' + key;
    const i18n = { language: 'it' };
    mock.module('react-i18next', () => ({ useTranslation: () => ({ t, i18n }) }));
    rerender(view());
    const translated = await screen.findByRole('row', { name: /Cloud/ });
    expect(screen.queryByRole('row', { name: /Other/ })).toBeNull();
    for (const key of keys) expect(within(translated).getByText('it-' + key)).toBeInTheDocument();
    expect(request).toHaveBeenCalledTimes(1);
  } finally {
    installI18nMock();
    request.mockRestore();
  }
});

test('a saved subscription view with Italian labels still opens in English', async () => {
  const sub = newItem('inventory/subscriptions', {
    catalog: [],
    people: [],
    assets: [],
  }) as Subscription;
  const request = spyOn(inventoryApi, 'subscriptions').mockResolvedValue([
    { ...sub, id: '1', product: 'Current' },
    { ...sub, id: '2', product: 'Old', active: false, expiresOn: '2000-03-29' },
  ]);
  const scope = 'inventory%2Fsubscriptions:qa:';
  localStorage.setItem('praetor_table_defaultview_' + scope, 'legacy');
  localStorage.setItem(
    'praetor_table_customviews_' + scope,
    JSON.stringify([
      {
        id: 'legacy',
        name: 'Legacy',
        hiddenColIds: [],
        columnOrder: [],
        sortState: null,
        filterState: {
          status: [it.inactive],
          frequency: [it.monthly],
          type: [it.ongoing],
          alerts: [it.expired],
          expiry: ['29/03/2000'],
        },
      },
    ]),
  );
  const t = (key: keyof typeof en, options?: { lng?: string }) =>
    (options?.lng === 'it' ? it : en)[key] ?? key;
  const i18n = { language: 'en' };
  mock.module('react-i18next', () => ({ useTranslation: () => ({ t, i18n }) }));
  try {
    render(
      <CurrentUserIdProvider userId="qa">
        <InventoryView
          view="inventory/subscriptions"
          permissions={['inventory.subscriptions.view']}
          currency="EUR"
        />
      </CurrentUserIdProvider>,
    );
    await screen.findByRole('row', { name: /Old/ });
    expect(screen.queryByRole('row', { name: /Current/ })).toBeNull();
  } finally {
    installI18nMock();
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
    expect(screen.queryByRole('row', { name: /Old/ })).toBeNull();
    expect(screen.queryByText('flagColumn')).toBeNull();
    await userEvent.setup().click(screen.getByRole('button', { name: 'table.clearFilters' }));
    await screen.findByRole('row', { name: /Old/ });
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
          'inventory.assets.add_type',
          'inventory.assets.edit_type',
          'inventory.assets.remove_type',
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
    expect(screen.getByText('common:states.loading')).toBeInTheDocument();
    expect(document.querySelector('.fa-circle-notch.fa-spin')).toBeNull();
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
          'inventory.assets.add_type',
          'inventory.assets.edit_type',
          'inventory.assets.remove_type',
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
    for (const name of ['personalTypes', 'manageFlags'])
      expect(screen.getByRole('menuitem', { name })).toBeTruthy();
    expect(screen.queryByText('recipients')).toBeNull();
  } finally {
    directory.mockRestore();
  }
});

test('internal type pages keep editing and confirmed deletion in scope and clamp the last page', async () => {
  const catalog = Array.from({ length: 11 }, (_, i) => ({
    id: 'internal-' + i,
    version: 1,
    kind: 'type' as const,
    scope: 'internal' as const,
    active: i !== 0,
    name: 'Stock ' + i,
  }));
  const directory = spyOn(inventoryApi, 'assets').mockResolvedValue({
    assets: [],
    people: [],
    catalog,
  });
  const types = spyOn(inventoryApi, 'types').mockImplementation(async (scope, size, offset) => {
    const items = catalog.filter((item) => item.scope === scope);
    return { total: items.length, items: items.slice(offset, offset + size) };
  });
  const save = spyOn(inventoryApi, 'saveOption').mockImplementation(async (item) => {
    const current = catalog.find((o) => o.id === item.id && o.scope === item.scope);
    if (!current) throw new Error('Wrong catalog');
    Object.assign(current, item, { version: item.version + 1 });
    return { id: item.id };
  });
  const remove = spyOn(inventoryApi, 'deleteType').mockImplementation(async (scope, item) => {
    catalog.splice(
      catalog.findIndex((o) => o.id === item.id && o.scope === scope),
      1,
    );
    return { id: item.id };
  });
  try {
    render(
      <InventoryView
        view="inventory/internal"
        permissions={[
          'inventory.assets.view',
          'inventory.catalog.update',
          'inventory.assets.add_type',
          'inventory.assets.edit_type',
          'inventory.assets.remove_type',
        ]}
        currency="EUR"
      />,
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'configuration' }));
    await user.click(screen.getByRole('menuitem', { name: 'internalTypes' }));
    const modal = within(await screen.findByRole('dialog'));
    await modal.findByText('Stock 0');
    expect(modal.queryByText('Stock 10')).toBeNull();
    expect(modal.getByText('enable')).toBeTruthy();
    expect(modal.queryByText('disable')).toBeNull();
    await user.click(modal.getByRole('button', { name: 'common:buttons.next' }));
    await modal.findByText('Stock 10');
    await user.click(modal.getByText('rename'));
    const input = modal.getByRole('textbox', { name: 'name' });
    await user.clear(input);
    await user.type(input, 'Projector');
    await user.click(modal.getByText('save'));
    await modal.findByText('Projector');
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({ scope: 'internal', name: 'Projector', id: 'internal-10' }),
      expect.any(String),
    );
    await user.click(modal.getByText('common:buttons.delete'));
    await user.click(await screen.findByText('buttons.noGoBack'));
    expect(remove).not.toHaveBeenCalled();
    await user.click(modal.getByText('common:buttons.delete'));
    await user.click(await screen.findByText('buttons.yesDelete'));
    await modal.findByText('Stock 0');
    expect(remove).toHaveBeenCalledWith(
      'internal',
      expect.objectContaining({ id: 'internal-10', version: 2 }),
      expect.any(String),
    );
    expect(modal.queryByText('Projector')).toBeNull();
    expect(modal.getByText('1 / 1')).toBeTruthy();
  } finally {
    for (const spy of [directory, types, save, remove]) spy.mockRestore();
  }
});

test('live search covers every page and keeps one focused draft above filtered results', async () => {
  const rows = Array.from({ length: 24 }, (_, i) => ({
    id: 'type-' + i,
    version: 1,
    kind: 'type' as const,
    scope: 'personal' as const,
    active: true,
    name: (i < 12 ? 'Camera ' : 'Tablet ') + i,
  }));
  const assets = spyOn(inventoryApi, 'assets').mockResolvedValue({
    assets: [],
    people: [],
    catalog: rows,
  });
  const types = spyOn(inventoryApi, 'types').mockImplementation(
    async (scope, size, offset, _signal, search = '') => {
      const filtered = rows.filter(
        (r) => r.scope === scope && r.name.toLowerCase().includes(search.toLowerCase()),
      );
      return { total: filtered.length, items: filtered.slice(offset, offset + size) };
    },
  );
  const save = spyOn(inventoryApi, 'saveOption')
    .mockRejectedValueOnce(new Error('retry'))
    .mockResolvedValue({ id: 'new' });
  try {
    render(
      <InventoryView
        view="inventory/personal"
        permissions={[
          'inventory.assets.view',
          'inventory.catalog.update',
          'inventory.assets.add_type',
          'inventory.assets.edit_type',
          'inventory.assets.remove_type',
        ]}
        currency="EUR"
      />,
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'configuration' }));
    await user.click(screen.getByRole('menuitem', { name: 'personalTypes' }));
    const modal = within(await screen.findByRole('dialog'));
    const search = modal.getByRole('searchbox', { name: 'searchTypes' });
    await modal.findByText('Camera 0');
    expect(modal.queryByRole('textbox')).toBeNull();
    await user.click(modal.getByRole('button', { name: 'common:buttons.next' }));
    await modal.findByText('2 / 3');
    await user.type(search, ' TaBlet ');
    await modal.findByText('1 / 2');
    expect(modal.queryByText('Camera 10')).toBeNull();
    await user.click(modal.getByRole('button', { name: 'common:buttons.next' }));
    await modal.findByText('Tablet 23');
    const add = modal.getByRole('button', { name: 'add' });
    await user.click(add);
    const input = modal.getByRole('textbox', { name: 'name' });
    expect(document.activeElement).toBe(input);
    expect((add as HTMLButtonElement).disabled).toBe(true);
    await modal.findByText('1 / 2');
    expect(modal.getAllByRole('listitem')).toHaveLength(10);
    expect(modal.getAllByRole('listitem')[0].contains(input)).toBe(true);
    expect((search as HTMLInputElement).value).toBe(' TaBlet ');
    await user.keyboard('Transient{Escape}');
    await modal.findByText('Tablet 23');
    expect(document.activeElement).toBe(search);
    expect(save).not.toHaveBeenCalled();
    await user.clear(search);
    await user.type(search, 'absent');
    await modal.findByText('empty');
    await user.click(add);
    await user.keyboard('Printer{Enter}');
    await modal.findByRole('alert');
    const retry = modal.getByRole('textbox', { name: 'name' });
    expect((retry as HTMLInputElement).value).toBe('Printer');
    expect(document.activeElement).toBe(retry);
    await user.keyboard(' A{Enter}');
    await modal.findByText('empty');
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({ scope: 'personal', kind: 'type', name: 'Printer A' }),
      expect.any(String),
    );
    expect(modal.queryByRole('textbox')).toBeNull();
    expect(document.activeElement).toBe(search);
    expect((search as HTMLInputElement).value).toBe('absent');
    // Refresh the parent once on close. A late background failure must not discard the next draft.
    expect(assets).toHaveBeenCalledTimes(1);
    await user.click(add);
    await user.keyboard('Next draft{Escape}');
    expect(assets).toHaveBeenCalledTimes(1);
    await user.keyboard('{Escape}');
    expect(assets).toHaveBeenCalledTimes(2);
  } finally {
    for (const spy of [types, save, assets]) spy.mockRestore();
  }
});

test('destination type load failures can be retried without losing edits', async () => {
  const assets = spyOn(inventoryApi, 'assets').mockResolvedValue({
    assets: [],
    people: [],
    catalog: [
      { id: 'nas', kind: 'type', active: true, name: 'NAS', scope: 'internal', version: 1 },
    ],
  });
  const types = spyOn(inventoryApi, 'types')
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue({
      items: [{ id: 'pc', kind: 'type', active: true, name: 'PC', scope: 'personal', version: 1 }],
      total: 1,
    });
  try {
    render(
      <InventoryView
        view="inventory/internal"
        permissions={['inventory.assets.view', 'inventory.assets.create']}
        currency="EUR"
      />,
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'newAsset' }));
    const modal = within(await screen.findByRole('dialog'));
    const code = modal.getByLabelText(/code/);
    await user.type(code, 'asset-91');
    await user.click(modal.getByLabelText(/placement/));
    await user.click(await screen.findByRole('option', { name: 'personalUse' }));
    await modal.findByText('loadError');
    expect(modal.queryByText('common:states.loading')).toBeNull();
    expect((modal.getByRole('button', { name: 'save' }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(modal.getByRole('button', { name: 'retry' }));
    await modal.findByText('chooseDestinationType');
    expect((code as HTMLInputElement).value).toBe('asset-91');
    expect(types).toHaveBeenCalledTimes(2);
  } finally {
    types.mockRestore();
    assets.mockRestore();
  }
});

test('an older type page cannot replace newer search results or discard a draft', async () => {
  const assets = spyOn(inventoryApi, 'assets').mockResolvedValue({
    assets: [],
    people: [],
    catalog: [],
  });
  const first = {
    id: 'nas',
    kind: 'type' as const,
    scope: 'internal' as const,
    version: 1,
    name: 'NAS',
    active: true,
  };
  const delayed = Promise.withResolvers<Awaited<ReturnType<typeof inventoryApi.types>>>();
  const types = spyOn(inventoryApi, 'types').mockImplementation(
    async (_scope, _size, offset, _signal, search) => {
      if (offset) return delayed.promise;
      if (search) return { items: [{ ...first, id: 'server', name: 'Server' }], total: 1 };
      return { items: [first], total: 11 };
    },
  );
  try {
    render(
      <InventoryView
        view="inventory/internal"
        permissions={[
          'inventory.assets.view',
          'inventory.catalog.update',
          'inventory.assets.add_type',
          'inventory.assets.edit_type',
          'inventory.assets.remove_type',
        ]}
        currency="EUR"
      />,
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'configuration' }));
    await user.click(screen.getByRole('menuitem', { name: 'internalTypes' }));
    const modal = within(await screen.findByRole('dialog'));
    await modal.findByText('NAS');
    await user.click(modal.getByRole('button', { name: 'common:buttons.next' }));
    expect(modal.queryByText('NAS')).toBeNull();
    expect(modal.queryByText('2 / 2')).toBeNull();
    await user.type(modal.getByRole('searchbox'), 'Server');
    await modal.findByText('Server');
    await user.click(modal.getByRole('button', { name: 'add' }));
    await user.keyboard('Printer');
    await act(async () => {
      delayed.resolve({ items: [first], total: 11 });
      await delayed.promise;
    });
    expect(modal.queryByText('NAS')).toBeNull();
    expect(modal.getByText('Server')).toBeTruthy();
    expect((modal.getByRole('textbox', { name: 'name' }) as HTMLInputElement).value).toBe(
      'Printer',
    );
  } finally {
    assets.mockRestore();
    types.mockRestore();
  }
});

test('opening and closing the archive keeps AutoFit widths from later pages', async () => {
  const directory: AssetDirectory = { assets: [], catalog: [], people: [], fullVisibility: true };
  const asset = newItem('inventory/personal', directory) as Asset;
  directory.assets = Array.from({ length: 12 }, (_, index) => ({
    ...asset,
    id: String(index),
    code: index === 11 ? 'wide-device' : 'device-' + index,
  }));
  const assets = spyOn(inventoryApi, 'assets').mockResolvedValue(directory);
  const read = spyOn(inventoryApi, 'archive').mockResolvedValue({ items: [], nextOffset: null });
  const width = spyOn(HTMLTableCellElement.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: HTMLTableCellElement) {
      return new DOMRect(0, 0, this.textContent?.includes('wide-device') ? 420 : 100, 25);
    },
  );
  try {
    const { container } = render(
      <InventoryView
        view="inventory/personal"
        permissions={['inventory.assets.view', 'inventory.assets.history']}
        currency="EUR"
      />,
    );
    await within(await screen.findByRole('table')).findByText('device-0');
    const code = container.querySelector('col');
    await waitFor(() => expect(code?.style.width).toBe('420px'));
    fireEvent.click(screen.getByRole('button', { name: 'archive' }));
    expect(code?.style.width).toBe('420px');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(code?.style.width).toBe('420px');
  } finally {
    width.mockRestore();
    assets.mockRestore();
    read.mockRestore();
  }
});

test('pasting archive rows preserves empty dates and never sends current placements', async () => {
  const assets = spyOn(inventoryApi, 'assets').mockResolvedValue({
    assets: [],
    catalog: [],
    people: [],
    fullVisibility: true,
  });
  const read = spyOn(inventoryApi, 'archive').mockResolvedValue({ items: [], nextOffset: null });
  const save = spyOn(inventoryApi, 'importArchive').mockResolvedValue({
    inserted: 2,
    duplicates: 0,
  });
  try {
    render(
      <InventoryView
        view="inventory/personal"
        permissions={[
          'inventory.assets.view',
          'inventory.assets.history',
          'inventory.assets.create',
        ]}
        currency="EUR"
      />,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'archive' }));
    fireEvent.click(await screen.findByRole('button', { name: 'archiveImport' }));
    const input = screen.getByRole('textbox', { name: 'archiveImport' });
    const multiline = 'QUOTE17-1366\t"Ex Dipendente\nReparto17-1366"\t2021-01-02\t2021-05-01';
    fireEvent.change(input, { target: { value: multiline } });
    fireEvent.click(screen.getByRole('button', { name: 'archiveSave' }));
    expect(save).not.toHaveBeenCalled();
    await screen.findByText('archiveInvalidCell');
    expect((input as HTMLTextAreaElement).value).toBe(multiline);
    fireEvent.change(input, { target: { value: 'ABC\tAlex\t2024-01-02\t2024-01-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'archiveSave' }));
    await screen.findByText('archiveInvalid');
    expect(save).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: 'ABC\tAlex\t\t2024-01-01\r\nOLD' } });
    fireEvent.click(screen.getByRole('button', { name: 'archiveSave' }));
    await screen.findByText('archiveResult');
    expect(save).toHaveBeenCalledWith(
      [
        { code: 'ABC', employee: 'Alex', effectiveOn: null, returnedOn: '2024-01-01' },
        { code: 'OLD', employee: null, effectiveOn: null, returnedOn: null },
      ],
      expect.any(String),
    );
  } finally {
    assets.mockRestore();
    read.mockRestore();
    save.mockRestore();
  }
});

for (const scenario of [
  'location',
  'available',
  'assigned',
  'recipient',
  'explicit date',
  'move',
]) {
  test('asset movement date on save: ' + scenario, async () => {
    const personal = scenario === 'available' || scenario === 'assigned';
    const scope = personal ? 'personal' : 'internal';
    const view = personal ? 'inventory/personal' : 'inventory/internal';
    const directory: AssetDirectory = {
      assets: [],
      people: [{ id: 'u', name: 'Example User', enabled: true, flagIds: [] }],
      catalog: [{ id: 'pc', name: 'PC', active: true, kind: 'type', scope, version: 1 }],
    };
    const asset = {
      ...(newItem(view, directory) as Asset),
      id: 'asset',
      code: 'A16',
      version: 4,
      destination: personal ? null : 'Room A',
      userId: scenario === 'assigned' ? 'u' : null,
      effectiveOn: '2019-03-01',
    };
    if (scenario === 'recipient') {
      asset.placement = 'transferred';
      asset.recipientId = 'a';
      asset.destination = 'Historical label';
      directory.catalog.push(
        { id: 'a', name: 'Renamed', active: true, kind: 'recipient', version: 2 },
        { id: 'b', name: 'Historical label', active: true, kind: 'recipient', version: 1 },
      );
    }
    directory.assets.push(asset);
    const load = spyOn(inventoryApi, 'assets').mockResolvedValue(directory);
    const save = spyOn(inventoryApi, 'saveAsset').mockResolvedValue({ id: asset.id });
    try {
      render(
        <InventoryView
          view={view}
          permissions={['inventory.assets.view', 'inventory.assets.update']}
          currency="EUR"
        />,
      );
      const user = userEvent.setup();
      if (scenario === 'recipient') {
        expect((await screen.findByRole('row', { name: /A16/ })).textContent).toContain('Renamed');
        await user.click(screen.getByRole('button', { name: 'table.filters placement' }));
        await user.type(screen.getByRole('searchbox'), 'renam');
        expect(screen.getByRole('menuitemcheckbox', { name: 'Renamed' })).toBeDefined();
        await user.keyboard('{Escape}');
      }
      await user.click(await screen.findByRole('button', { name: 'edit A16' }));
      const modal = within(await screen.findByRole('dialog'));
      if (personal || scenario === 'recipient') {
        const choices = personal ? ['Example User', 'available'] : ['Historical label', 'Renamed'];
        if (asset.userId) choices.reverse();
        for (const name of choices) {
          await user.click(modal.getByLabelText(personal ? /assignee/ : /recipient/));
          await user.click(await screen.findByRole('option', { name }));
        }
      } else {
        if (scenario === 'explicit date') {
          await user.click(modal.getByLabelText(/effectiveOn/));
          await user.click(await screen.findByRole('button', { name: '15' }));
        }
        const location = modal.getByLabelText(/destination/);
        fireEvent.change(location, { target: { value: 'Room B' } });
        if (scenario !== 'move') fireEvent.change(location, { target: { value: 'Room A ' } });
      }
      await user.type(modal.getByLabelText(/brand/), 'New');
      await user.click(modal.getByRole('button', { name: 'save' }));
      expect(save).toHaveBeenCalledTimes(1);
      expect(save.mock.calls[0][0]).toMatchObject({
        placement: asset.placement,
        userId: asset.userId,
        recipientId: asset.recipientId,
        brand: 'New',
        version: 4,
        effectiveOn:
          scenario === 'move'
            ? getLocalDateString()
            : scenario === 'explicit date'
              ? '2019-03-15'
              : asset.effectiveOn,
      });
    } finally {
      save.mockRestore();
      load.mockRestore();
    }
  });
}

test('an uncertain subscription save keeps its key until a new form is opened', async () => {
  const load = spyOn(inventoryApi, 'subscriptions').mockResolvedValue([]);
  const save = spyOn(inventoryApi, 'saveSubscription')
    .mockRejectedValueOnce(new Error('lost response'))
    .mockResolvedValue({ id: 'created' });
  try {
    const user = userEvent.setup();
    render(
      <InventoryView
        view="inventory/subscriptions"
        permissions={['inventory.subscriptions.view', 'inventory.subscriptions.create']}
        currency="EUR"
      />,
    );
    async function open() {
      await user.click(await screen.findByRole('button', { name: 'newSubscription' }));
      const modal = within(await screen.findByRole('dialog'));
      fireEvent.change(modal.getByLabelText(/product/), { target: { value: 'Same' } });
      fireEvent.change(modal.getByLabelText(/supplier/), { target: { value: 'Provider' } });
      return modal.getByRole('button', { name: 'save' });
    }
    const submit = await open();
    await user.click(submit);
    await screen.findByText('saveError');
    await user.click(submit);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await user.click(await open());
    const keys = save.mock.calls.map(([, key]) => key);
    expect(keys).toHaveLength(3);
    expect(keys[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
  } finally {
    load.mockRestore();
    save.mockRestore();
  }
});

test('disabling another recipient preserves the current rename draft', async () => {
  const first = { id: 'a', kind: 'recipient' as const, name: 'First', version: 1, active: true };
  const second = { ...first, id: 'b', name: 'Second' };
  const load = spyOn(inventoryApi, 'assets').mockResolvedValue({
    assets: [],
    people: [],
    catalog: [first, second],
  });
  const save = spyOn(inventoryApi, 'saveOption').mockResolvedValue({ id: second.id });
  try {
    render(
      <InventoryView
        view="inventory/internal"
        permissions={['inventory.assets.view', 'inventory.catalog.update']}
        currency="EUR"
      />,
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'configuration' }));
    await user.click(screen.getByRole('menuitem', { name: 'recipients' }));
    const modal = within(await screen.findByRole('dialog'));
    await user.click(modal.getAllByRole('button', { name: 'rename' })[0]);
    const field = modal.getByRole('textbox', { name: 'name' });
    fireEvent.change(field, { target: { value: 'New first' } });
    await user.click(modal.getAllByRole('button', { name: 'disable' })[1]);
    expect(field).toHaveValue('New first');
    await user.click(modal.getByRole('button', { name: 'save' }));
    expect(save.mock.calls.map(([item]) => item)).toEqual([
      { ...second, active: false },
      { ...first, name: 'New first' },
    ]);
    expect(field).toHaveValue('');
  } finally {
    load.mockRestore();
    save.mockRestore();
  }
});

for (const [view, header, italian, english] of [
  ['inventory/personal', 'assignee', it.available, en.available],
  ['inventory/personal', 'alerts', it.expired, en.expired],
  ['inventory/internal', 'status', it.internalUse, en.internalUse],
  ['inventory/personal', 'warranty', '29/03/2000', '3/29/2000'],
  ['inventory/personal', 'effectiveOn', '17/03/2000', '3/17/2000'],
  ['inventory/internal', 'warranty', '29/03/2000', '3/29/2000'],
  ['inventory/internal', 'effectiveOn', '17/03/2000', '3/17/2000'],
] as const) {
  test(`changing language keeps the ${view} filter for ${header}`, async () => {
    const directory: AssetDirectory = {
      assets: [],
      catalog: [],
      people: [{ id: 'u', name: 'Example', enabled: true, flagIds: [] }],
    };
    const asset = newItem(view, directory) as Asset;
    directory.assets = [
      { ...asset, id: '1', code: 'Match', warrantyUntil: '2000-03-29', effectiveOn: '2000-03-17' },
      {
        ...asset,
        id: '2',
        code: 'Other',
        ...(view === 'inventory/personal' ? { userId: 'u' } : { placement: 'transferred' }),
      },
    ];
    const load = spyOn(inventoryApi, 'assets').mockResolvedValue(directory);
    const renderView = () => (
      <InventoryView view={view} permissions={['inventory.assets.view']} currency="EUR" />
    );
    const language = (language: string) => {
      const t = (key: keyof typeof en, options?: { lng?: string }) =>
        ((options?.lng ?? language) === 'it' ? it : en)[key] ?? key;
      mock.module('react-i18next', () => ({ useTranslation: () => ({ t, i18n: { language } }) }));
    };
    try {
      language('it');
      const { rerender } = render(renderView());
      const user = userEvent.setup();
      await user.click(await screen.findByRole('button', { name: 'table.filters ' + it[header] }));
      fireEvent.click(screen.getByRole('menuitemcheckbox', { name: italian }));
      await user.keyboard('{Escape}');
      expect(screen.queryByRole('row', { name: /Other/ })).toBeNull();
      language('en');
      rerender(renderView());
      expect(screen.getByRole('row', { name: /Match/ })).toHaveTextContent(english);
      expect(screen.queryByRole('row', { name: /Other/ })).toBeNull();
      expect(load).toHaveBeenCalledTimes(1);
    } finally {
      load.mockRestore();
      installI18nMock();
    }
  });
}

test('an English asset register restores both date filters from a saved Italian view', async () => {
  const directory: AssetDirectory = { assets: [], catalog: [], people: [] };
  const asset = newItem('inventory/personal', directory) as Asset;
  const match = {
    ...asset,
    id: '1',
    code: 'Match',
    warrantyUntil: '2026-03-19',
    effectiveOn: '2026-03-17',
  };
  directory.assets = [
    match,
    { ...match, id: '2', code: 'Other warranty', warrantyUntil: null },
    { ...match, id: '3', code: 'Other movement', effectiveOn: '2026-03-18' },
  ];
  const load = spyOn(inventoryApi, 'assets').mockResolvedValue(directory);
  const scope = 'inventory%2Fpersonal:qa:';
  localStorage.setItem('praetor_table_defaultview_' + scope, 'legacy');
  localStorage.setItem(
    'praetor_table_customviews_' + scope,
    JSON.stringify([
      {
        id: 'legacy',
        name: 'Legacy',
        hiddenColIds: [],
        columnOrder: [],
        sortState: null,
        filterState: { expiry: ['19/03/2026'], effective: ['17/03/2026'] },
      },
    ]),
  );
  try {
    render(
      <CurrentUserIdProvider userId="qa">
        <InventoryView
          view="inventory/personal"
          permissions={['inventory.assets.view']}
          currency="EUR"
        />
      </CurrentUserIdProvider>,
    );
    await screen.findByRole('row', { name: /Match/ });
    expect(screen.queryByRole('row', { name: /Other/ })).toBeNull();
  } finally {
    load.mockRestore();
  }
});

test('a failed refresh from a previous save keeps the next subscription draft', async () => {
  const refresh = Promise.withResolvers<Subscription[]>();
  const load = spyOn(inventoryApi, 'subscriptions')
    .mockResolvedValueOnce([])
    .mockReturnValueOnce(refresh.promise)
    .mockResolvedValue([]);
  const save = spyOn(inventoryApi, 'saveSubscription').mockResolvedValue({ id: 'created' });
  try {
    const user = userEvent.setup();
    render(
      <InventoryView
        view="inventory/subscriptions"
        permissions={['inventory.subscriptions.view', 'inventory.subscriptions.create']}
        currency="EUR"
      />,
    );
    for (const product of ['First', 'Second']) {
      await user.click(await screen.findByRole('button', { name: 'newSubscription' }));
      const modal = within(await screen.findByRole('dialog'));
      fireEvent.change(modal.getByLabelText(/product/), { target: { value: product } });
      fireEvent.change(modal.getByLabelText(/supplier/), { target: { value: 'Provider' } });
      if (product === 'Second') {
        await act(async () => refresh.reject(new Error('refresh failed')));
        expect(screen.getByText('loadError')).toBeInTheDocument();
        expect(screen.getByLabelText(/product/)).toHaveValue('Second');
      }
      await user.click(modal.getByRole('button', { name: 'save' }));
    }
    expect(save.mock.calls.map(([item]) => item.product)).toEqual(['First', 'Second']);
    await waitFor(() => expect(screen.queryByText('loadError')).toBeNull());
  } finally {
    save.mockRestore();
    load.mockRestore();
  }
});
