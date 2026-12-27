import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CurrentUserIdProvider } from '../../contexts/CurrentUserContext';
import type {
  CreateViewBody,
  SavedViewDto,
  ViewDirectoryUser,
  ViewShare,
} from '../../services/api/views';
import { installI18nMock } from '../helpers/i18n';
import { clearSpyStateAfterAll } from '../helpers/mockCleanup.ts';
import { renderWithActions } from '../helpers/render';
const render = renderWithActions(
  'access.views.create',
  'access.views.update',
  'access.views.delete',
  'access.views.share',
);

installI18nMock();

const CURRENT_USER_ID = 'me';

// Server DTOs returned by the mocked viewsApi.list. The owned view is editable/deletable/
// shareable; the read-shared view is apply + duplicate only.
const OWNED_VIEW: SavedViewDto = {
  id: 'sv-owned',
  ownerId: CURRENT_USER_ID,
  ownerName: 'Me Owner',
  kind: 'table',
  scopeKey: 'people.directory',
  name: 'My Owned View',
  config: {
    schemaVersion: 2,
    hiddenColIds: [],
    columnOrder: ['name', 'age'],
    sortState: null,
    filterState: {},
  },
  access: 'owner',
  createdAt: 1,
  updatedAt: 1,
};

const READ_SHARED_VIEW: SavedViewDto = {
  id: 'sv-shared',
  ownerId: 'u2',
  ownerName: 'Bob Builder',
  kind: 'table',
  scopeKey: 'people.directory',
  name: 'Bob Shared View',
  config: {
    schemaVersion: 2,
    hiddenColIds: ['age'],
    columnOrder: ['age', 'name'],
    sortState: null,
    filterState: {},
  },
  access: 'read',
  createdAt: 2,
  updatedAt: 2,
};

const listMock = mock(
  async (_kind: string, _scopeKey: string, _signal?: AbortSignal): Promise<SavedViewDto[]> => [],
);
const setDefaultMock = mock(async (_id: string, _enabled: boolean) => undefined);
const createMock = mock(async (body: CreateViewBody): Promise<SavedViewDto> => ({
  id: `sv-new-${createMock.mock.calls.length}`,
  ownerId: CURRENT_USER_ID,
  ownerName: 'Me Owner',
  kind: body.kind,
  scopeKey: body.scopeKey,
  name: body.name,
  config: body.config,
  access: 'owner',
  createdAt: 99,
  updatedAt: 99,
}));
const updateMock = mock(async (id: string): Promise<SavedViewDto> => ({ ...OWNED_VIEW, id }));
const removeMock = mock(async (_id: string): Promise<void> => {});
// ShareViewModal is rendered for real (not stubbed) so this file never mock.module-replaces a
// component another suite tests — a global override would leak into ShareViewModal.test.tsx. These
// feed the modal's own loads; kept empty since this suite only checks that Share opens the modal
// for the right view (the modal's behavior is covered by ShareViewModal.test.tsx).
const directoryMock = mock(async (_signal?: AbortSignal): Promise<ViewDirectoryUser[]> => []);
const getSharesMock = mock(async (_id: string, _signal?: AbortSignal): Promise<ViewShare[]> => []);
const replaceSharesMock = mock(
  async (_id: string, shares: ViewShare[]): Promise<ViewShare[]> => shares,
);

mock.module('../../services/api/views', () => ({
  viewsApi: {
    setDefault: setDefaultMock,
    list: listMock,
    create: createMock,
    update: updateMock,
    remove: removeMock,
    directory: directoryMock,
    getShares: getSharesMock,
    replaceShares: replaceSharesMock,
  },
}));

clearSpyStateAfterAll();

const StandardTable = (await import('../../components/shared/StandardTable')).default;

type Row = { id: string; name: string; age: number };

const sampleRows: Row[] = [
  { id: '1', name: 'Alice', age: 30 },
  { id: '2', name: 'Bob', age: 25 },
];

const sampleColumns = [
  { header: 'Name', accessorKey: 'name' as const, id: 'name' },
  { header: 'Age', accessorKey: 'age' as const, id: 'age' },
];

const renderTable = (props: Partial<Parameters<typeof StandardTable<Row>>[0]> = {}) =>
  render(
    <CurrentUserIdProvider userId={CURRENT_USER_ID}>
      <StandardTable<Row> title="People" data={sampleRows} columns={sampleColumns} {...props} />
    </CurrentUserIdProvider>,
  );

const openCustomViews = async () => {
  const user = userEvent.setup();
  await user.click(screen.getByLabelText('table.columnSettings'));
  await user.click(screen.getByText('table.customViews'));
  return user;
};

// Radix DropdownMenuItem fires `onSelect` on its own pointer/keyboard handling, which
// userEvent.click doesn't reproduce in happy-dom. Mirror the existing StandardTable suite:
// click the resolved `[role="menuitem"]` element directly via fireEvent.
const clickMenuItemByText = (text: string) => {
  const item = screen.getByText(text).closest('[role="menuitem"]') as HTMLElement;
  act(() => fireEvent.click(item));
};

describe('<StandardTable /> server-backed sharing', () => {
  beforeEach(() => {
    localStorage.clear();
    listMock.mockClear();
    setDefaultMock.mockClear();
    createMock.mockClear();
    updateMock.mockClear();
    removeMock.mockClear();
    directoryMock.mockClear();
    getSharesMock.mockClear();
    replaceSharesMock.mockClear();
    listMock.mockImplementation(async () => []);
    directoryMock.mockImplementation(async () => []);
    getSharesMock.mockImplementation(async () => []);
  });

  afterEach(() => {
    localStorage.clear();
  });

  test('never adopts browser-wide filters or uploads unowned presets', async () => {
    localStorage.setItem('praetor_table_filters_people', JSON.stringify({ name: ['Alice'] }));
    localStorage.setItem(
      'praetor_table_customviews_people',
      JSON.stringify([
        {
          id: 'old',
          name: 'Unowned',
          hiddenColIds: [],
          sortState: null,
          filterState: { name: ['Alice'] },
        },
      ]),
    );
    renderTable({ viewKey: 'people.directory' });
    await waitFor(() => expect(listMock).toHaveBeenCalled());
    expect(screen.getByText('Bob')).toBeInTheDocument();
    expect(createMock).not.toHaveBeenCalled();
    expect(localStorage.getItem('praetor_table_filters_people')).toBeNull();
  });

  test('switching role or account resets filters and returning restores only that scope', () => {
    const table = (userId: string, role: string) => (
      <CurrentUserIdProvider userId={userId} role={role}>
        <StandardTable<Row> title="People" data={sampleRows} columns={sampleColumns} />
      </CurrentUserIdProvider>
    );
    localStorage.setItem(
      'praetor_table_filters_People:a%3Ab:c',
      JSON.stringify({ name: ['Alice'] }),
    );
    const { rerender } = render(table('a:b', 'c'));
    expect(screen.queryByText('Bob')).toBeNull();
    rerender(table('a:b', 'd'));
    expect(screen.getByText('Bob')).toBeInTheDocument();
    rerender(table('a', 'b:c'));
    expect(screen.getByText('Bob')).toBeInTheDocument();
    rerender(table('a:b', 'c'));
    expect(screen.queryByText('Bob')).toBeNull();
  });

  test('a shared default wins on entry without changing the last local selection', async () => {
    localStorage.setItem('praetor_table_activeview_People:me:', OWNED_VIEW.id);
    listMock.mockImplementation(async () => [OWNED_VIEW, { ...READ_SHARED_VIEW, isDefault: true }]);
    renderTable({ viewKey: 'people.directory' });
    await waitFor(() => expect(screen.queryByText('Age')).toBeNull());
    expect(localStorage.getItem('praetor_table_activeview_People:me:')).toBe(OWNED_VIEW.id);
    await openCustomViews();
    await screen.findByText(/table.columns · Bob Shared View/);
    fireEvent.click(screen.getByLabelText('table.removeDefaultView'));
    await waitFor(() => expect(setDefaultMock).toHaveBeenCalledWith(READ_SHARED_VIEW.id, false));
    expect(updateMock).not.toHaveBeenCalled();
  });

  test('automatic shared filters do not become fallback filters after revocation', async () => {
    listMock.mockImplementation(async () => [
      {
        ...READ_SHARED_VIEW,
        isDefault: true,
        config: { ...READ_SHARED_VIEW.config, filterState: { name: ['Alice'] } },
      },
    ]);
    const first = renderTable({ viewKey: 'people.directory' });
    await waitFor(() => expect(screen.queryByText('Bob')).toBeNull());
    first.unmount();
    listMock.mockImplementation(async () => []);
    renderTable({ viewKey: 'people.directory' });
    await screen.findByText('Bob');
    await openCustomViews();
    expect(screen.queryByText('Bob Shared View')).toBeNull();
  });

  test('reapplying an active shared view refreshes its name and layout, then drops a revoked view', async () => {
    listMock.mockImplementation(async () => [{ ...READ_SHARED_VIEW, isDefault: true }]);
    renderTable({ viewKey: 'people.directory' });
    await waitFor(() => expect(screen.queryByText('Age')).toBeNull());
    await openCustomViews();
    listMock.mockImplementation(async () => [
      {
        ...READ_SHARED_VIEW,
        name: 'Updated',
        config: { ...READ_SHARED_VIEW.config, hiddenColIds: [], filterState: { name: ['Alice'] } },
      },
    ]);
    fireEvent.click(await screen.findByText('Bob Shared View'));
    await screen.findByText('Age');
    await waitFor(() => expect(screen.queryByText('Bob')).toBeNull());
    expect(localStorage.getItem('praetor_table_filters_People:me:')).toBeNull();
    await openCustomViews();
    listMock.mockImplementation(async () => []);
    fireEvent.click(await screen.findByText('Updated'));
    await screen.findByText('Bob');
    expect(localStorage.getItem('praetor_table_activeview_People:me:')).toBeNull();
    await openCustomViews();
    expect(screen.queryByText('Updated')).toBeNull();
  });

  test('a revoked menu entry cannot replace a different default', async () => {
    const preferred = { ...OWNED_VIEW, isDefault: true };
    listMock.mockImplementation(async () => [preferred, READ_SHARED_VIEW]);
    renderTable({ viewKey: 'people.directory' });
    await openCustomViews();
    listMock.mockImplementation(async () => [preferred]);
    fireEvent.click(await screen.findByText('Bob Shared View'));
    await waitFor(() => expect(listMock).toHaveBeenCalledTimes(2));
    expect(screen.getByText('Age')).toBeInTheDocument();
    expect(localStorage.getItem('praetor_table_activeview_People:me:')).toBeNull();
  });

  test('a failed refresh never applies the cached layout and retry honors the selection over the default', async () => {
    const preferred = { ...OWNED_VIEW, isDefault: true };
    listMock.mockImplementation(async () => [preferred, READ_SHARED_VIEW]);
    renderTable({ viewKey: 'people.directory' });
    await openCustomViews();
    listMock.mockImplementationOnce(async () => {
      throw new Error('offline');
    });
    fireEvent.click(await screen.findByText('Bob Shared View'));
    await openCustomViews();
    await screen.findByText('views.loadViewsFailed');
    expect(document.querySelector('thead')?.textContent).toContain('Age');
    fireEvent.click(screen.getByText('views.retry'));
    await waitFor(() =>
      expect(localStorage.getItem('praetor_table_activeview_People:me:')).toBe(READ_SHARED_VIEW.id),
    );
    expect(document.querySelector('thead')?.textContent).not.toContain('Age');
  });

  test('a slow selection cannot overwrite a newer manual sort', async () => {
    listMock.mockImplementation(async () => [READ_SHARED_VIEW]);
    renderTable({ viewKey: 'people.directory', data: [...sampleRows].reverse() });
    await openCustomViews();
    const pending = Promise.withResolvers<SavedViewDto[]>();
    listMock.mockImplementationOnce(() => pending.promise);
    fireEvent.click(await screen.findByText('Bob Shared View'));
    await waitFor(() => expect(listMock).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByText('Name'));
    await act(async () => pending.resolve([READ_SHARED_VIEW]));
    expect(screen.getByText('Age')).toBeInTheDocument();
    expect(document.querySelector('tbody tr')?.textContent).toContain('Alice');
    expect(localStorage.getItem('praetor_table_activeview_People:me:')).toBeNull();
  });

  test('a deep link wins over the default', async () => {
    listMock.mockImplementation(async () => [{ ...READ_SHARED_VIEW, isDefault: true }]);
    renderTable({ viewKey: 'people.directory', initialFilterState: { name: ['Alice'] } });
    await openCustomViews();
    await screen.findByLabelText('table.removeDefaultView');
    expect(screen.queryByText(/table.columns · Bob/)).toBeNull();
    expect(screen.queryByText('Bob')).toBeNull();
  });

  test('viewKey set loads server views via viewsApi.list', async () => {
    listMock.mockImplementation(async () => [OWNED_VIEW]);
    renderTable({ viewKey: 'people.directory' });

    await waitFor(() => expect(listMock).toHaveBeenCalledTimes(1));
    expect(listMock.mock.calls[0][0]).toBe('table');
    expect(listMock.mock.calls[0][1]).toBe('people.directory');

    await openCustomViews();
    expect(await screen.findByText('My Owned View')).toBeInTheDocument();
  });

  test('disables the save-order suggestion while server views are loading', async () => {
    let resolveList: ((views: SavedViewDto[]) => void) | undefined;
    listMock.mockImplementationOnce(
      () =>
        new Promise<SavedViewDto[]>((resolve) => {
          resolveList = resolve;
        }),
    );
    renderTable({ viewKey: 'people.directory' });
    await waitFor(() => expect(listMock).toHaveBeenCalledTimes(1));

    await userEvent.click(screen.getByLabelText('table.columnSettings'));
    fireEvent.keyDown(screen.getByLabelText('table.reorderColumnHandle: Name'), {
      key: 'ArrowRight',
    });
    await userEvent.keyboard('{Escape}');
    const saveOrderButton = screen.getByRole('button', { name: 'table.saveColumnOrderTip' });
    expect(saveOrderButton).toBeDisabled();

    if (!resolveList) throw new Error('View list request did not start');
    act(() => resolveList?.([]));
    await waitFor(() => expect(saveOrderButton).toBeEnabled());

    const user = userEvent.setup();
    await user.click(saveOrderButton);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  test('keeps the persisted active view when the initial load fails (does not clear it)', async () => {
    localStorage.setItem('praetor_table_activeview_People:me:', 'sv-keep');
    // The initial list fails (transient outage / 500).
    listMock.mockImplementationOnce(async () => {
      throw new Error('boom');
    });

    renderTable({ viewKey: 'people.directory' });
    await waitFor(() => expect(listMock).toHaveBeenCalledTimes(1));
    await openCustomViews();
    // The failed load surfaces the error/retry row (so the apply guard has run)...
    await screen.findByText('views.loadViewsFailed');
    // ...and the persisted active marker is NOT cleared — a later retry could still resolve it.
    expect(localStorage.getItem('praetor_table_activeview_People:me:')).toBe('sv-keep');
  });

  test('migrates legacy localStorage views to the server on the first server-backed load', async () => {
    // A view the user created before the upgrade, under the legacy title-slug key.
    localStorage.setItem(
      'praetor_table_customviews_People:me:',
      JSON.stringify([
        {
          id: 'old-1',
          name: 'Legacy View',
          hiddenColIds: ['age'],
          sortState: null,
          filterState: {},
        },
      ]),
    );
    // Server starts empty, then returns the uploaded row on the post-migration re-list.
    let listCalls = 0;
    listMock.mockImplementation(async () => {
      listCalls += 1;
      return listCalls === 1 ? [] : [{ ...OWNED_VIEW, id: 'sv-mig', name: 'Legacy View' }];
    });

    renderTable({ viewKey: 'people.directory' });

    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1));
    const body = createMock.mock.calls[0][0];
    expect(body.kind).toBe('table');
    expect(body.scopeKey).toBe('people.directory');
    expect(body.name).toBe('Legacy View');
    expect(body.config.schemaVersion).toBe(2);
    expect(body.config.hiddenColIds).toEqual(['age']);
    expect(body.config.columnOrder).toEqual(['name', 'age']);

    await openCustomViews();
    expect(await screen.findByText('Legacy View')).toBeInTheDocument();
  });

  test('waits for asynchronously resolved columns before migrating legacy views', async () => {
    localStorage.setItem(
      'praetor_table_customviews_People:me:',
      JSON.stringify([
        {
          id: 'old-1',
          name: 'Async Legacy View',
          hiddenColIds: ['age'],
          columnOrder: ['age', 'name'],
          sortState: { colId: 'age', px: 'desc' },
          filterState: { age: ['30'] },
        },
      ]),
    );
    listMock.mockImplementation(async () => []);

    const { rerender } = render(
      <CurrentUserIdProvider userId={CURRENT_USER_ID}>
        <StandardTable<Row>
          title="People"
          data={sampleRows}
          columns={undefined}
          viewKey="people.directory"
        />
      </CurrentUserIdProvider>,
    );

    await Promise.resolve();
    expect(listMock).not.toHaveBeenCalled();
    expect(createMock).not.toHaveBeenCalled();
    expect(localStorage.getItem('praetor_table_customviews_People:me:')).toContain(
      'Async Legacy View',
    );
    expect(localStorage.getItem('praetor_table_viewsmigrated_people.directory:me:')).toBeNull();

    rerender(
      <CurrentUserIdProvider userId={CURRENT_USER_ID}>
        <StandardTable<Row>
          title="People"
          data={sampleRows}
          columns={sampleColumns}
          viewKey="people.directory"
        />
      </CurrentUserIdProvider>,
    );

    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1));
    const config = createMock.mock.calls[0][0].config;
    expect(config.hiddenColIds).toEqual(['age']);
    expect(config.columnOrder).toEqual(['age', 'name']);
    expect(config.sortState).toEqual({ colId: 'age', px: 'desc' });
    expect(config.filterState).toEqual({ age: ['30'] });
  });

  test('leaves migration retryable (pending) when an upload fails, preserving legacy views', async () => {
    localStorage.setItem(
      'praetor_table_customviews_People:me:',
      JSON.stringify([
        { id: 'old-1', name: 'Legacy View', hiddenColIds: [], sortState: null, filterState: {} },
      ]),
    );
    listMock.mockImplementation(async () => []);
    // The (only) upload fails transiently.
    createMock.mockImplementationOnce(async () => {
      throw new Error('network');
    });

    renderTable({ viewKey: 'people.directory' });
    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1));

    // The sentinel stays 'pending' (not 'done') and the legacy view is preserved, so a later
    // load retries it instead of stranding the user's pre-upgrade views.
    await waitFor(() =>
      expect(localStorage.getItem('praetor_table_viewsmigrated_people.directory:me:')).toBe(
        'pending',
      ),
    );
    expect(localStorage.getItem('praetor_table_customviews_People:me:')).toContain('Legacy View');
  });

  test('re-points the active view to the new server id when migrating the active legacy view', async () => {
    localStorage.setItem(
      'praetor_table_customviews_People:me:',
      JSON.stringify([
        {
          id: 'old-1',
          name: 'Legacy View',
          hiddenColIds: ['age'],
          sortState: null,
          filterState: {},
        },
      ]),
    );
    // The user had that legacy view active before the upgrade.
    localStorage.setItem('praetor_table_activeview_People:me:', 'old-1');

    let listCalls = 0;
    listMock.mockImplementation(async () => {
      listCalls += 1;
      return listCalls === 1 ? [] : [{ ...OWNED_VIEW, id: 'sv-mig', name: 'Legacy View' }];
    });
    createMock.mockImplementationOnce(async (body) => ({
      ...OWNED_VIEW,
      id: 'sv-mig',
      name: body.name,
    }));

    renderTable({ viewKey: 'people.directory' });
    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1));

    // The active marker now points at the new server id, so the preset stays applied after upgrade.
    await waitFor(() =>
      expect(localStorage.getItem('praetor_table_activeview_People:me:')).toBe('sv-mig'),
    );
  });

  test('still migrates when the only server rows are shared (not owned) views', async () => {
    localStorage.setItem(
      'praetor_table_customviews_People:me:',
      JSON.stringify([
        { id: 'old-1', name: 'Legacy View', hiddenColIds: [], sortState: null, filterState: {} },
      ]),
    );
    // The list is non-empty but holds ONLY a shared view — the user has no OWN views, so a
    // shared-with-me row must not suppress migrating their local presets.
    let listCalls = 0;
    listMock.mockImplementation(async () => {
      listCalls += 1;
      return listCalls === 1
        ? [READ_SHARED_VIEW]
        : [READ_SHARED_VIEW, { ...OWNED_VIEW, id: 'sv-mig', name: 'Legacy View' }];
    });

    renderTable({ viewKey: 'people.directory' });
    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1));
    expect(createMock.mock.calls[0][0].name).toBe('Legacy View');
  });

  test('does not migrate when the server already has views (no duplication)', async () => {
    localStorage.setItem(
      'praetor_table_customviews_People:me:',
      JSON.stringify([
        { id: 'old-1', name: 'Legacy View', hiddenColIds: [], sortState: null, filterState: {} },
      ]),
    );
    // Server is non-empty → migration claims the sentinel but uploads nothing.
    listMock.mockImplementation(async () => [OWNED_VIEW]);

    renderTable({ viewKey: 'people.directory' });
    await openCustomViews();
    await screen.findByText('My Owned View');
    expect(createMock).not.toHaveBeenCalled();
  });

  test('owner sees edit, delete and share actions on an owned view', async () => {
    listMock.mockImplementation(async () => [OWNED_VIEW]);
    renderTable({ viewKey: 'people.directory' });
    await waitFor(() => expect(listMock).toHaveBeenCalledTimes(1));

    await openCustomViews();
    await screen.findByText('My Owned View');

    expect(screen.getByLabelText('table.renameView')).toBeInTheDocument();
    expect(screen.getByLabelText('table.deleteView')).toBeInTheDocument();
    expect(screen.getByLabelText('views.shareView')).toBeInTheDocument();
    expect(screen.getByLabelText('views.duplicateView')).toBeInTheDocument();
  });

  const openRenamedView = async () => {
    const sortedView: SavedViewDto = {
      ...OWNED_VIEW,
      id: 'sv-sorted',
      name: 'Sorted View',
      config: {
        schemaVersion: 2,
        hiddenColIds: [],
        columnOrder: ['age', 'name'],
        sortState: { colId: 'name', px: 'asc' },
        filterState: {},
      },
    };
    listMock.mockImplementation(async () => [sortedView]);
    updateMock.mockImplementation(async (id) => ({ ...sortedView, id }));

    renderTable({ viewKey: 'people.directory' });
    await waitFor(() => expect(listMock).toHaveBeenCalledTimes(1));
    await openCustomViews();
    await screen.findByText('Sorted View');

    act(() => fireEvent.click(screen.getByLabelText('table.renameView')));
    const nameInput = (await screen.findByPlaceholderText(
      'table.viewNamePlaceholder',
    )) as HTMLInputElement;
    act(() => fireEvent.change(nameInput, { target: { value: 'Renamed' } }));
    return sortedView;
  };

  test('locks the custom view draft while a save is pending', async () => {
    const pending = Promise.withResolvers<SavedViewDto>();
    createMock.mockReturnValueOnce(pending.promise);
    renderTable({ viewKey: 'people.directory' });
    await openCustomViews();
    clickMenuItemByText('buttons.add');
    const name = await screen.findByPlaceholderText('table.viewNamePlaceholder');
    fireEvent.change(name, { target: { value: 'New view' } });
    const save = screen.getByText('table.save');
    fireEvent.click(save);
    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1));
    expect(name).toBeDisabled();
    expect(save).toBeDisabled();
    expect(screen.getByText('table.deselectAllCols')).toBeDisabled();
    expect(screen.getByLabelText('table.reorderColumnHandle: Name')).toHaveAttribute(
      'draggable',
      'false',
    );
    await act(async () => pending.resolve({ ...OWNED_VIEW, name: 'New view' }));
    expect(name).not.toBeInTheDocument();
  });

  test('renaming sends no stale config from the opening snapshot', async () => {
    const sortedView = await openRenamedView();
    act(() => fireEvent.click(screen.getByText('table.save')));
    await waitFor(() => expect(updateMock).toHaveBeenCalledTimes(1));
    expect(updateMock).toHaveBeenCalledWith(sortedView.id, { name: 'Renamed' });
  });

  test('editing a view changes its saved order while keeping sort/filter', async () => {
    await openRenamedView();
    const nameHandle = document.querySelector<HTMLElement>(
      '[data-custom-view-column-drag-handle="name"]',
    );
    if (!nameHandle) throw new Error('Missing custom view column keyboard handle');
    act(() => fireEvent.keyDown(nameHandle, { key: 'ArrowUp' }));
    act(() => fireEvent.click(screen.getByText('table.save')));

    await waitFor(() => expect(updateMock).toHaveBeenCalledTimes(1));
    const [, patch] = updateMock.mock.calls.at(-1) as unknown as [
      string,
      { name: string; config: { columnOrder: unknown; sortState: unknown } },
    ];
    expect(patch.name).toBe('Renamed');
    expect(patch.config.columnOrder).toEqual(['name', 'age']);
    expect(patch.config.sortState).toEqual({ colId: 'name', px: 'asc' });
  });

  test('read recipient sees apply + duplicate but no edit/delete/share', async () => {
    listMock.mockImplementation(async () => [READ_SHARED_VIEW]);
    renderTable({ viewKey: 'people.directory' });
    await waitFor(() => expect(listMock).toHaveBeenCalledTimes(1));

    await openCustomViews();
    await screen.findByText('Bob Shared View');

    // The owner avatar (labelled "Shared by …") and the read chip render for a non-owned view.
    expect(screen.getByText('views.sharedBy')).toBeInTheDocument();
    expect(screen.getByText('views.permissionRead')).toBeInTheDocument();

    // Duplicate is available to everyone; edit/delete/share are owner/write-gated.
    expect(screen.getByLabelText('views.duplicateView')).toBeInTheDocument();
    expect(screen.queryByLabelText('table.renameView')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('table.deleteView')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('views.shareView')).not.toBeInTheDocument();
  });

  test('opening Share mounts the real ShareViewModal for the owned view', async () => {
    listMock.mockImplementation(async () => [OWNED_VIEW]);
    renderTable({ viewKey: 'people.directory' });
    await waitFor(() => expect(listMock).toHaveBeenCalledTimes(1));

    await openCustomViews();
    await screen.findByText('My Owned View');

    act(() => {
      fireEvent.click(screen.getByLabelText('views.shareView'));
    });

    // The real modal mounts (its search box renders) and loads shares for the view it opened on.
    await screen.findByPlaceholderText('views.searchUsers');
    await waitFor(() => expect(getSharesMock).toHaveBeenCalledTimes(1));
    expect(getSharesMock.mock.calls[0][0]).toBe('sv-owned');
  });

  test('duplicate on a read view creates a new owned view via viewsApi.create', async () => {
    listMock.mockImplementation(async () => [READ_SHARED_VIEW]);
    renderTable({ viewKey: 'people.directory' });
    await waitFor(() => expect(listMock).toHaveBeenCalledTimes(1));

    await openCustomViews();
    await screen.findByText('Bob Shared View');

    act(() => {
      fireEvent.click(screen.getByLabelText('views.duplicateView'));
    });

    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1));
    const body = createMock.mock.calls[0][0];
    expect(body.kind).toBe('table');
    expect(body.scopeKey).toBe('people.directory');
    expect(body.name).toBe('Bob Shared View');
    expect(body.config.hiddenColIds).toEqual(['age']);
    expect(body.config.columnOrder).toEqual(['age', 'name']);
  });
});

describe('<StandardTable /> legacy localStorage mode (no viewKey)', () => {
  beforeEach(() => {
    localStorage.clear();
    listMock.mockClear();
    setDefaultMock.mockClear();
    createMock.mockClear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  test('local defaults are isolated by user and table, even when tabs reuse a component', async () => {
    const view = {
      id: 'local',
      name: 'Local',
      hiddenColIds: ['age'],
      sortState: null,
      filterState: {},
    };
    for (const key of ['first', 'second'])
      localStorage.setItem('praetor_table_customviews_' + key + ':a:', JSON.stringify([view]));
    const table = (userId: string, persistenceKey: string, localDefaultScope?: string) => (
      <CurrentUserIdProvider userId={userId}>
        <StandardTable
          title="People"
          persistenceKey={persistenceKey}
          localDefaultScope={localDefaultScope}
          localFallbackFilterState={{ name: ['Alice'] }}
          data={sampleRows}
          columns={sampleColumns}
        />
      </CurrentUserIdProvider>
    );
    const { rerender } = render(table('a', 'first'));
    await openCustomViews();
    fireEvent.click(screen.getByLabelText('table.setDefaultView'));
    await screen.findByLabelText('table.removeDefaultView');
    rerender(table('b', 'first'));
    expect(screen.getByText('Age')).toBeInTheDocument();
    rerender(table('a', 'first', 'another-page'));
    expect(screen.getByText('Age')).toBeInTheDocument();
    rerender(table('a', 'second'));
    expect(screen.getByText('Age')).toBeInTheDocument();
    expect(screen.queryByText('Bob')).toBeNull();
    rerender(table('a', 'first'));
    expect(screen.getByText('Bob')).toBeInTheDocument();
    expect(screen.queryByText('Age')).toBeNull();
    await openCustomViews();
    fireEvent.click(screen.getByLabelText('table.deleteView'));
    expect(localStorage.getItem('praetor_table_defaultview_first:a:')).toBeNull();
    expect(setDefaultMock).not.toHaveBeenCalled();
  });

  test('does not call the server and persists a created view to localStorage', async () => {
    renderTable();

    await openCustomViews();
    // Legacy mode never touches the views API.
    expect(listMock).not.toHaveBeenCalled();

    clickMenuItemByText('buttons.add');

    // Name the view in the reused CustomViewModal and save (its footer uses table.save).
    const nameInput = screen.getByPlaceholderText('table.viewNamePlaceholder') as HTMLInputElement;
    act(() => fireEvent.change(nameInput, { target: { value: 'Local Only View' } }));
    act(() => fireEvent.click(screen.getByText('table.save')));

    const stored = localStorage.getItem('praetor_table_customviews_People:me:');
    expect(stored).toContain('Local Only View');
    expect(createMock).not.toHaveBeenCalled();

    // Legacy mode exposes the clipboard export action, never the server-only Share/Duplicate.
    await openCustomViews();
    await screen.findByText('Local Only View');
    expect(screen.getByLabelText('table.exportView')).toBeInTheDocument();
    expect(screen.queryByLabelText('views.shareView')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('views.duplicateView')).not.toBeInTheDocument();
  });
});
