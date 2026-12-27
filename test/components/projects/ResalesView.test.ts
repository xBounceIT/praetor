import { describe, expect, mock, test } from 'bun:test';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { Resale } from '../../../types';
import { installI18nMock } from '../../helpers/i18n';
import { reactTest } from '../../helpers/reactTest';

installI18nMock();

mock.module('../../../services/api/views', () => ({
  viewsApi: {
    list: () => Promise.resolve([]),
    create: () => Promise.reject(new Error('not used')),
    update: () => Promise.reject(new Error('not used')),
    remove: () => Promise.resolve(),
    directory: () => Promise.resolve([]),
    getShares: () => Promise.resolve([]),
    replaceShares: () => Promise.resolve([]),
  },
}));

const ResalesView = (await import('../../../components/projects/ResalesView')).default;

const readSource = async () => {
  return Bun.file(new URL('../../../components/projects/ResalesView.tsx', import.meta.url)).text();
};

const resale: Resale = {
  id: 'resale-1',
  clientOrderId: 'CO-1',
  supplierOrderId: 'SO-1',
  clientName: 'Acme Corp',
  supplierName: 'Northwind Supplies',
  supplierOrderCost: 1200,
  activityCostTotal: 500,
  resaleRevenue: 1500,
  costVariance: 700,
  startDate: '2026-06-01',
  dueDate: '2026-06-30',
  notes: null,
  createdAt: 1780300800000,
  updatedAt: 1780300800000,
  activities: [
    {
      id: 'activity-1',
      updatedAt: 1780300800000,
      resaleId: 'resale-1',
      name: 'License renewal',
      billingFrequency: 'one_time',
      categoryId: 'cat-1',
      categoryName: 'Licenses',
      cost: 500,
      revenue: 1500,
      released: true,
      dueDate: '2026-06-30',
      notes: null,
    },
  ],
};

const renderResalesView = (
  resales: Resale[] = [],
  permissions = ['projects.resales.view', 'projects.economics.view'],
  callbacks: Partial<
    Pick<
      React.ComponentProps<typeof ResalesView>,
      | 'onUpdateActivity'
      | 'onAddActivity'
      | 'onAddResale'
      | 'onCreateCategory'
      | 'onUpdateCategory'
      | 'orderOptions'
    >
  > = {},
) => {
  const view = (resales: Resale[]) =>
    React.createElement(
      TooltipProvider,
      null,
      React.createElement(ResalesView, {
        resales,
        categories: [
          { id: 'cat-1', name: 'Licenses', activityCount: 1, hasLinkedActivities: true },
          { id: 'cat-2', name: 'Hardware' },
        ],
        orderOptions: [],
        permissions,
        currency: 'EUR',
        onAddResale: async () => null,
        onDeleteResale: async () => {},
        onAddActivity: async () => null,
        onUpdateActivity: async () => null,
        onDeleteActivity: async () => null,
        onCreateCategory: async () => null,
        onUpdateCategory: async () => null,
        onDeleteCategory: async () => {},
        ...callbacks,
      }),
    );
  const result = render(view(resales));
  return { ...result, setResales: (rows: Resale[]) => result.rerender(view(rows)) };
};

const getTabRow = () => {
  const row = screen.getByRole('tablist').closest<HTMLElement>('[data-slot="page-action-row"]');
  if (!row) throw new Error('Missing tab action row');
  return within(row);
};

describe('ResalesView wiring', () => {
  test('renders Rivendite and disabled Attività tabs until a resale row is selected', async () => {
    const user = userEvent.setup();
    renderResalesView([resale]);

    expect(screen.getByRole('tab', { name: 'resales.tabs.archive' })).toBeDefined();
    const activitiesTab = screen.getByRole('tab', { name: 'resales.tabs.activities' });
    expect(activitiesTab).toHaveAttribute('disabled');
    expect(screen.getByText('resales.title')).toBeDefined();
    const categories = getTabRow().getByRole('button', { name: 'resales.manageCategories' });
    expect(categories.hasAttribute('disabled')).toBe(true);
    expect(screen.queryAllByRole('button', { name: 'resales.addResale' }).length).toBe(0);

    const resaleRow = screen.getByText('CO-1').closest('tr');
    expect(resaleRow).not.toBeNull();
    await user.click(resaleRow as HTMLTableRowElement);

    expect(activitiesTab).not.toHaveAttribute('disabled');
    expect(screen.getByText('License renewal')).toBeDefined();
    expect(screen.queryAllByRole('button', { name: 'resales.addActivity' }).length).toBe(0);
  });

  test('counts every saved activity and prevents deleting its category', async () => {
    const user = userEvent.setup();
    const first = resale.activities[0];
    const { setResales } = renderResalesView(
      [resale],
      [
        'projects.resales.view',
        'projects.resales.create',
        'projects.resales.delete',
        'projects.economics.view',
        'projects.economics.edit',
      ],
    );
    await user.click(getTabRow().getByRole('button', { name: 'resales.manageCategories' }));
    const dialog = within(await screen.findByRole('dialog'));
    const row = (name: string) => within(dialog.getByRole('row', { name: new RegExp(name) }));
    expect(row('Licenses').getByText('1')).toBeVisible();
    const second = { ...first, id: 'activity-2' };
    setResales([{ ...resale, activities: [first, second] }]);
    expect(row('Licenses').getByText('2')).toBeVisible();
    setResales([{ ...resale, activities: [first, { ...second, categoryId: 'cat-2' }] }]);
    expect(row('Licenses').getByText('1')).toBeVisible();
    expect(row('Hardware').getByText('1')).toBeVisible();
    setResales([resale]);
    expect(row('Hardware').getByText('0')).toBeVisible();
    setResales([]);
    expect(row('Licenses').getByText('0')).toBeVisible();
    setResales([{ ...resale, activities: [{ ...first, categoryId: 'cat-2' }] }]);
    await user.click(row('Hardware').getByLabelText('table.rowActions'));
    expect(await screen.findByRole('menuitem', { name: 'common:buttons.delete' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  test('shows and clears inline errors for reversed periods and oversized draft names', async () => {
    const user = userEvent.setup();
    renderResalesView(
      [],
      [
        'projects.resales.view',
        'projects.resales.create',
        'projects.economics.view',
        'projects.economics.edit',
      ],
    );
    await user.click(screen.getByRole('button', { name: 'resales.addResale' }));
    const start = screen.getByLabelText(/resales.fields.startDate/);
    const due = screen.getByLabelText(/resales.fields.dueDate/);
    await user.click(start);
    await user.click(await screen.findByText('20', { selector: 'span' }));
    await user.click(due);
    await user.click(await screen.findByText('10', { selector: 'span' }));
    const draftName = screen.getByPlaceholderText('resales.columns.activityName');
    fireEvent.change(draftName, { target: { value: 'a'.repeat(256) } });
    for (const amount of screen.getAllByPlaceholderText('0,00')) await user.type(amount, '0');
    await user.click(screen.getByRole('button', { name: 'common:buttons.create' }));
    expect(screen.getByText('resales.validation.activityNameLimit')).toBeVisible();
    fireEvent.change(draftName, { target: { value: '📦'.repeat(255) } });
    await user.click(screen.getByRole('button', { name: 'common:buttons.create' }));
    expect(screen.queryByText('resales.validation.activityNameLimit')).toBeNull();
    expect(due.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('resales.validation.dateOrder')).toBeVisible();
    await user.click(start);
    await user.click(await screen.findByText('10', { selector: 'span' }));
    expect(screen.queryByText('resales.validation.dateOrder')).toBeNull();
  });

  test('groups archive actions on the tab row and switches to add activity on selection', async () => {
    const user = userEvent.setup();
    renderResalesView(
      [resale],
      [
        'projects.resales.view',
        'projects.resales.create',
        'projects.economics.view',
        'projects.economics.edit',
      ],
    );

    const tabRow = getTabRow();
    const categories = tabRow.getByRole('button', { name: 'resales.manageCategories' });
    const addResale = tabRow.getByRole('button', { name: 'resales.addResale' });
    expect(categories.nextElementSibling?.textContent).toBe('resales.addResale');
    await user.click(addResale);
    expect(await screen.findByRole('heading', { name: 'resales.createTitle' })).toBeVisible();
    await user.keyboard('{Escape}');

    await user.click(screen.getByText('CO-1'));
    expect(screen.queryAllByRole('button', { name: 'resales.manageCategories' }).length).toBe(0);
    expect(screen.queryAllByRole('button', { name: 'resales.addResale' }).length).toBe(0);
    const addActivity = tabRow.getByRole('button', { name: 'resales.addActivity' });
    await user.click(addActivity);
    expect(await screen.findByRole('dialog')).toBeVisible();
  });

  test('validates names and amounts before adding an activity to an existing resale', async () => {
    const user = userEvent.setup();
    const keys: string[] = [];
    const create = mock(async (_id: string, _body: unknown, intent: { key: string }) => {
      keys.push(intent.key);
      return null;
    });
    renderResalesView(
      [resale],
      [
        'projects.resales.view',
        'projects.resales.create',
        'projects.economics.view',
        'projects.economics.edit',
      ],
      { onAddActivity: create },
    );
    await user.click(screen.getByText('CO-1'));
    await user.click(screen.getByRole('button', { name: 'resales.addActivity' }));
    const dialog = within(await screen.findByRole('dialog'));
    await user.type(dialog.getByLabelText(/resales.columns.activityName/), 'New license');
    await user.click(dialog.getByLabelText(/resales.columns.category/));
    await user.click(await screen.findByText('Licenses', { selector: '[role="option"] *' }));
    const submit = dialog.getByRole('button', { name: 'common:buttons.create' });
    await user.click(submit);
    expect(create).not.toHaveBeenCalled();
    expect(dialog.getAllByText('common:validation.required')).toHaveLength(2);
    const cost = dialog.getByLabelText(/resales.columns.cost/);
    await user.type(cost, '10000000000000');
    await user.type(dialog.getByLabelText(/resales.columns.revenue/), '12,50');
    await user.click(submit);
    expect(create).not.toHaveBeenCalled();
    expect(cost).toHaveAccessibleDescription('resales.validation.costLimit');
    await user.clear(cost);
    await user.type(cost, '0');
    const name = dialog.getByLabelText(/resales.columns.activityName/);
    fireEvent.change(name, { target: { value: '📦'.repeat(256) } });
    await user.click(submit);
    expect(create).not.toHaveBeenCalled();
    expect(dialog.getByText('resales.validation.activityNameLimit')).toBeVisible();
    fireEvent.change(name, { target: { value: 'New license' } });
    await user.click(submit);
    expect(create).toHaveBeenCalledWith(
      'resale-1',
      expect.objectContaining({ name: 'New license', cost: 0, revenue: 12.5 }),
      expect.objectContaining({ key: expect.any(String) }),
    );
    // An uncertain response leaves the form open. An unchanged retry keeps
    // its key, while a new submission after changing the payload gets a new one.
    await user.click(submit);
    expect(keys[1]).toBe(keys[0]);
    await user.type(dialog.getByLabelText(/resales.columns.activityName/), ' 2');
    await user.click(submit);
    expect(keys).toHaveLength(3);
    expect(keys[2]).not.toBe(keys[0]);
  });

  const activityPermissions = [
    'projects.resales.view',
    'projects.resales.create',
    'projects.resales.update',
    'projects.economics.view',
    'projects.economics.edit',
  ];
  const editActivity = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole('button', { name: 'table.rowActions' }));
    await user.click(screen.getByRole('menuitem', { name: 'common:buttons.edit' }));
    return within(await screen.findByRole('dialog'));
  };

  test('previews the sum of individually stored revenues', async () => {
    const user = userEvent.setup();
    renderResalesView([], activityPermissions);
    await user.click(screen.getByRole('button', { name: 'resales.addResale' }));
    await user.click(screen.getByRole('button', { name: 'resales.addActivity' }));
    const revenue = screen.getByLabelText('resales.fields.resaleRevenue');
    const amounts = screen.getAllByPlaceholderText('0,00');
    for (const [value, expected] of [
      ['1,005', '2,02 EUR'],
      ['0,004', '0,00 EUR'],
    ]) {
      for (const index of [1, 3]) fireEvent.change(amounts[index], { target: { value } });
      expect(revenue).toHaveValue(expected);
    }
  });

  test('locks initial rows during creation and keeps the draft and retry key on failure', async () => {
    const user = userEvent.setup();
    const pending = Promise.withResolvers<Resale | null>();
    const create = mock<React.ComponentProps<typeof ResalesView>['onAddResale']>()
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValue(null);
    renderResalesView([], activityPermissions, {
      onAddResale: create,
      orderOptions: [
        {
          clientId: 'c1',
          clientName: resale.clientName,
          clientOrderId: resale.clientOrderId,
          supplierOrders: [
            { id: resale.supplierOrderId, supplierName: resale.supplierName, total: 1200 },
          ],
        },
      ],
    });
    await user.click(screen.getByRole('button', { name: 'resales.addResale' }));
    const dialog = within(screen.getByRole('dialog'));
    for (const label of [
      /common:labels.client/,
      /resales.fields.clientOrder/,
      /resales.fields.supplierOrder/,
    ]) {
      await user.click(dialog.getByLabelText(label));
      await user.click(await screen.findByRole('option'));
    }
    for (const label of [/resales.fields.startDate/, /resales.fields.dueDate/]) {
      await user.click(dialog.getByLabelText(label));
      await user.click(await screen.findByText('10', { selector: 'span' }));
    }
    const name = screen.getByPlaceholderText('resales.columns.activityName');
    await user.type(name, 'First');
    for (const amount of screen.getAllByPlaceholderText('0,00')) await user.type(amount, '1,005');
    const submit = screen.getByRole('button', { name: 'common:buttons.create' });
    await user.click(submit);
    expect(create).toHaveBeenCalledTimes(1);
    expect(name).toBeDisabled();
    expect(screen.getByRole('button', { name: 'resales.addActivity' })).toBeDisabled();
    expect(submit).toBeDisabled();
    await act(async () => pending.resolve(null));
    expect(name).toBeEnabled();
    expect(name).toHaveValue('First');
    await user.click(submit);
    expect(create.mock.calls[1]).toEqual(create.mock.calls[0]);
    expect(create.mock.calls[1][0].activities[0].revenue).toBe(1.005);
  });

  test.each(['create', 'edit'])(
    'locks category input during %s and restores it on failure',
    async (mode) => {
      const user = userEvent.setup();
      const pending = Promise.withResolvers<null>();
      const save = mock(() => pending.promise);
      renderResalesView([], activityPermissions, {
        onCreateCategory: save,
        onUpdateCategory: save,
      });
      await user.click(screen.getByRole('button', { name: 'resales.manageCategories' }));
      if (mode === 'edit') {
        const row = within(screen.getByRole('row', { name: /Hardware/ }));
        await user.click(row.getByLabelText('table.rowActions'));
        await user.click(await screen.findByRole('menuitem', { name: 'common:buttons.edit' }));
      }
      const input = screen.getByLabelText('resales.fields.categoryName');
      await user.clear(input);
      await user.type(input, 'New');
      const submit = screen.getByRole('button', {
        name: mode === 'edit' ? 'common:buttons.save' : 'common:buttons.create',
      });
      await user.click(submit);
      expect(save).toHaveBeenCalledTimes(1);
      expect(input).toBeDisabled();
      expect(submit).toBeDisabled();
      await act(async () => pending.resolve(null));
      expect(input).toBeEnabled();
      expect(input).toHaveValue('New');
    },
  );

  test('a late rename cannot clear a new category draft after cancellation', async () => {
    const user = userEvent.setup();
    const pending = Promise.withResolvers<{ id: string; name: string }>();
    renderResalesView([], activityPermissions, { onUpdateCategory: () => pending.promise });
    await user.click(screen.getByRole('button', { name: 'resales.manageCategories' }));
    const row = within(screen.getByRole('row', { name: /Hardware/ }));
    await user.click(row.getByLabelText('table.rowActions'));
    await user.click(await screen.findByRole('menuitem', { name: 'common:buttons.edit' }));
    const input = screen.getByLabelText('resales.fields.categoryName');
    await user.type(input, ' 2');
    await user.click(screen.getByRole('button', { name: 'common:buttons.save' }));
    await user.click(screen.getByRole('button', { name: 'common:buttons.cancel' }));
    await user.type(input, 'Draft');
    await act(async () => pending.resolve({ id: 'cat-2', name: 'Hardware 2' }));
    expect(input).toHaveValue('Draft');
  });

  test('keeps edits made during a save and submits them against the returned activity version', async () => {
    const user = userEvent.setup();
    const pending = Promise.withResolvers<Resale | null>();
    const update = mock<React.ComponentProps<typeof ResalesView>['onUpdateActivity']>()
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValue(resale);
    renderResalesView([resale], activityPermissions, { onUpdateActivity: update });
    await user.click(screen.getByText('CO-1'));
    const dialog = await editActivity(user);
    const save = dialog.getByRole('button', { name: 'common:buttons.save' });
    const notes = dialog.getByLabelText(/resales.columns.notes/);
    await user.type(notes, 'First');
    await user.click(save);
    await user.type(notes, ' draft');
    const saved = { ...resale.activities[0], notes: 'First', updatedAt: resale.updatedAt + 1 };
    await act(async () => pending.resolve({ ...resale, activities: [saved] }));
    expect(screen.getByRole('dialog')).toBeVisible();
    expect(notes).toHaveValue('First draft');
    await user.click(save);
    expect(update).toHaveBeenCalledTimes(2);
    expect(update.mock.calls[1]).toEqual([
      resale.id,
      saved.id,
      expect.objectContaining({ notes: 'First draft' }),
      { key: expect.any(String), expectedUpdatedAt: resale.updatedAt + 1 },
    ]);
    expect(update.mock.calls[1][3].key).not.toBe(update.mock.calls[0][3].key);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  type UpdateActivity = React.ComponentProps<typeof ResalesView>['onUpdateActivity'];
  const openAmountEditor = async (field: 'cost' | 'revenue', update: UpdateActivity) => {
    const user = userEvent.setup();
    renderResalesView([resale], activityPermissions, { onUpdateActivity: update });
    await user.click(screen.getByText('CO-1'));
    const dialog = await editActivity(user);
    const input = dialog.getByLabelText(new RegExp(`resales.columns.${field}`));
    const save = dialog.getByRole('button', { name: 'common:buttons.save' });
    return { user, dialog, input, save };
  };

  test.each([
    ['cost', 1.235, 1.24],
    ['revenue', 1.235, 1.24],
    ['cost', 1.23, 1.23],
    ['revenue', 1.005, 1.01],
    ['cost', 0.004, 0],
    ['revenue', 9_999_999_999_999.984, 9_999_999_999_999.98],
    ['cost', 1.4649999999999999, 1.46],
  ] as const)('keeps pending %s edits when %s is stored as %s', async (field, amount, stored) => {
    const pending = Promise.withResolvers<Resale>();
    const update = mock<UpdateActivity>()
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValue(null);
    const { user, input, save } = await openAmountEditor(field, update);
    fireEvent.change(input, { target: { value: String(amount).replace('.', ',') } });
    await user.click(save);
    expect(update.mock.calls[0][2][field]).toBe(amount);
    fireEvent.change(input, { target: { value: '2,25' } });
    const saved = { ...resale.activities[0], [field]: stored, updatedAt: resale.updatedAt + 1 };
    await act(async () => pending.resolve({ ...resale, activities: [saved] }));
    expect(input).toHaveValue('2,25');
    expect(save).toBeEnabled();
    await user.click(save);
    expect(update.mock.calls[1][2][field]).toBe(2.25);
    expect(update.mock.calls[1][3].expectedUpdatedAt).toBe(saved.updatedAt);
    expect(update.mock.calls[1][3].key).not.toBe(update.mock.calls[0][3].key);
  });

  test.each(['cost', 'revenue'] as const)(
    'blocks a pending %s edit when a replay differs by one cent',
    async (field) => {
      const retry = Promise.withResolvers<Resale>();
      const update = mock<UpdateActivity>()
        .mockResolvedValueOnce(null)
        .mockReturnValueOnce(retry.promise);
      const { user, dialog, input, save } = await openAmountEditor(field, update);
      fireEvent.change(input, { target: { value: '1,235' } });
      await user.click(save);
      await user.click(save);
      expect(update.mock.calls[1]).toEqual(update.mock.calls[0]);
      fireEvent.change(input, { target: { value: '2,25' } });
      const other = { ...resale.activities[0], [field]: 1.23, updatedAt: resale.updatedAt + 2 };
      await act(async () => retry.resolve({ ...resale, activities: [other] }));
      expect(input).toHaveValue('2,25');
      expect(dialog.getByText('resales.validation.activitySaveConflict')).toBeVisible();
      expect(save).toBeDisabled();
      await user.click(save);
      expect(update).toHaveBeenCalledTimes(2);
    },
  );

  test('does not overwrite intervening server changes on an uncertain retry', async () => {
    const user = userEvent.setup();
    const retry = Promise.withResolvers<Resale | null>();
    const update = mock<React.ComponentProps<typeof ResalesView>['onUpdateActivity']>()
      .mockResolvedValueOnce(null)
      .mockReturnValueOnce(retry.promise)
      .mockResolvedValue(null);
    renderResalesView([resale], activityPermissions, { onUpdateActivity: update });
    await user.click(screen.getByText('CO-1'));
    const dialog = await editActivity(user);
    const save = dialog.getByRole('button', { name: 'common:buttons.save' });
    await user.click(save);
    await user.click(save);
    expect(update.mock.calls[1][3]).toEqual(update.mock.calls[0][3]);
    await user.type(dialog.getByLabelText(/resales.columns.notes/), 'Pending');
    await user.click(save);
    expect(update).toHaveBeenCalledTimes(2);
    await act(async () =>
      retry.resolve({
        ...resale,
        activities: [
          {
            ...resale.activities[0],
            name: 'New authoritative name',
            updatedAt: resale.updatedAt + 2,
          },
        ],
      }),
    );
    expect(dialog.getByLabelText(/resales.columns.activityName/)).toHaveValue(
      'New authoritative name',
    );
    await user.click(save);
    expect(update.mock.calls[2][2]).toMatchObject({
      notes: 'Pending',
      name: 'New authoritative name',
    });
    expect(update.mock.calls[2][3].expectedUpdatedAt).toBe(resale.updatedAt + 2);
    expect(dialog.getByLabelText(/resales.columns.notes/)).toHaveValue('Pending');
  });

  test.each([true, false])(
    'keeps pending edits without guessing the created activity (ID available: %s)',
    async (identified) => {
      const user = userEvent.setup();
      const pending = Promise.withResolvers<Resale>();
      const create = mock(() => pending.promise);
      const update = mock(async () => resale);
      renderResalesView([resale], activityPermissions, {
        onAddActivity: create,
        onUpdateActivity: update,
      });
      await user.click(screen.getByText('CO-1'));
      await user.click(screen.getByRole('button', { name: 'resales.addActivity' }));
      const dialog = within(await screen.findByRole('dialog'));
      await user.type(dialog.getByLabelText(/resales.columns.activityName/), 'New');
      await user.type(dialog.getByLabelText(/resales.columns.cost/), '5');
      await user.type(dialog.getByLabelText(/resales.columns.revenue/), '6');
      await user.click(dialog.getByRole('button', { name: 'common:buttons.create' }));
      await user.type(dialog.getByLabelText(/resales.columns.notes/), 'Later');
      const added = {
        ...resale.activities[0],
        id: 'created',
        name: 'New',
        cost: 5,
        revenue: 6,
        updatedAt: 43,
      };
      await act(async () =>
        pending.resolve({
          ...resale,
          createdActivityId: identified ? added.id : undefined,
          activities: [...resale.activities, added, { ...added, id: 'another' }],
        }),
      );
      if (!identified) {
        expect(dialog.getByLabelText(/resales.columns.notes/)).toHaveValue('Later');
        expect(dialog.getByRole('button', { name: 'common:buttons.create' })).toBeDisabled();
        expect(update).not.toHaveBeenCalled();
        return;
      }
      await user.click(screen.getByRole('button', { name: 'common:buttons.save' }));
      expect(create).toHaveBeenCalledTimes(1);
      expect(update).toHaveBeenCalledWith(
        resale.id,
        added.id,
        expect.objectContaining({ notes: 'Later' }),
        expect.objectContaining({ expectedUpdatedAt: 43 }),
      );
    },
  );

  test('preserves overlapping edits for review instead of silently overwriting a replay', async () => {
    const user = userEvent.setup();
    const pending = Promise.withResolvers<Resale | null>();
    const update = mock(() => pending.promise);
    renderResalesView([resale], activityPermissions, { onUpdateActivity: update });
    await user.click(screen.getByText('CO-1'));
    const dialog = await editActivity(user);
    const save = dialog.getByRole('button', { name: 'common:buttons.save' });
    await user.click(save);
    const notes = dialog.getByLabelText(/resales.columns.notes/);
    await user.type(notes, 'Local');
    await act(async () =>
      pending.resolve({
        ...resale,
        activities: [
          { ...resale.activities[0], notes: 'External', updatedAt: resale.updatedAt + 3 },
        ],
      }),
    );
    expect(notes).toHaveValue('Local');
    expect(dialog.getByText('resales.validation.activitySaveConflict')).toBeVisible();
    expect(save).toBeDisabled();
    await user.click(save);
    expect(update).toHaveBeenCalledTimes(1);
  });

  test('keeps later input on failure and ignores a stale success after reopening', async () => {
    const user = userEvent.setup();
    const failure = Promise.withResolvers<Resale | null>();
    const late = Promise.withResolvers<Resale | null>();
    const update = mock<React.ComponentProps<typeof ResalesView>['onUpdateActivity']>()
      .mockReturnValueOnce(failure.promise)
      .mockReturnValueOnce(late.promise);
    renderResalesView([resale], activityPermissions, { onUpdateActivity: update });
    await user.click(screen.getByText('CO-1'));
    const dialog = await editActivity(user);
    const save = dialog.getByRole('button', { name: 'common:buttons.save' });
    await user.click(save);
    const notes = dialog.getByLabelText(/resales.columns.notes/);
    await user.type(notes, 'Keep');
    await act(async () => failure.resolve(null));
    expect(notes).toHaveValue('Keep');
    expect(save).toBeEnabled();
    await user.click(save);
    expect(update.mock.calls[1][3].key).not.toBe(update.mock.calls[0][3].key);
    expect(update.mock.calls[1][3].expectedUpdatedAt).toBe(resale.activities[0].updatedAt);
    await user.click(dialog.getByRole('button', { name: 'common:buttons.cancel' }));
    const reopened = await editActivity(user);
    await user.type(reopened.getByLabelText(/resales.columns.notes/), 'New draft');
    await act(async () => late.resolve(resale));
    expect(screen.getByRole('dialog')).toBeVisible();
    expect(reopened.getByLabelText(/resales.columns.notes/)).toHaveValue('New draft');
  });

  test('keeps cleared amounts in the draft until explicit values are submitted', async () => {
    const user = userEvent.setup();
    const update = mock(async () => resale);
    renderResalesView(
      [resale],
      [
        'projects.resales.view',
        'projects.resales.update',
        'projects.economics.view',
        'projects.economics.edit',
      ],
      { onUpdateActivity: update },
    );
    await user.click(screen.getByText('CO-1'));
    const dialog = await editActivity(user);
    const cost = dialog.getByLabelText(/resales.columns.cost/);
    const revenue = dialog.getByLabelText(/resales.columns.revenue/);
    const save = dialog.getByRole('button', { name: 'common:buttons.save' });
    await user.clear(cost);
    await user.tab();
    await user.click(save);
    expect(update).not.toHaveBeenCalled();
    expect(cost).toHaveAccessibleDescription('common:validation.required');
    expect(revenue).toHaveValue('1.500');
    await user.type(cost, '0');
    await user.clear(revenue);
    await user.click(save);
    expect(update).not.toHaveBeenCalled();
    expect(revenue).toHaveAccessibleDescription('common:validation.required');
    await user.type(revenue, ',');
    await user.click(save);
    expect(update).not.toHaveBeenCalled();
    expect(revenue).toHaveAccessibleDescription('resales.validation.nonNegative');
    await user.clear(revenue);
    await user.type(revenue, '10000000000000');
    await user.click(save);
    expect(update).not.toHaveBeenCalled();
    expect(revenue).toHaveAccessibleDescription('resales.validation.revenueLimit');
    await user.clear(revenue);
    await user.type(revenue, '0,00');
    await user.click(save);
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith(
      'resale-1',
      'activity-1',
      expect.objectContaining({ cost: 0, revenue: 0 }),
      expect.objectContaining({
        key: expect.any(String),
        expectedUpdatedAt: resale.activities[0].updatedAt ?? 0,
      }),
    );
  });

  test('hides cached resale rows when the financial grant is revoked', () => {
    renderResalesView([resale], ['projects.resales.view', 'projects.resales.update']);
    expect(screen.queryAllByText('CO-1')).toHaveLength(0);
    expect(screen.queryAllByRole('button', { name: 'resales.manageCategories' })).toHaveLength(0);
  });

  reactTest('does not enable category editing with only financial read', () => {
    renderResalesView(
      [resale],
      ['projects.resales.view', 'projects.resales.update', 'projects.economics.view'],
    );
    expect(getTabRow().getByRole('button', { name: 'resales.manageCategories' })).toHaveAttribute(
      'disabled',
    );
  });

  test.each(['update', 'delete'])(
    'keeps categories available with %s but no create permission',
    async (action) => {
      const user = userEvent.setup();
      renderResalesView(
        [],
        [
          'projects.resales.view',
          'projects.economics.view',
          ...(action === 'update' ? ['projects.economics.edit'] : []),
          `projects.resales.${action}`,
        ],
      );

      const categories = getTabRow().getByRole('button', { name: 'resales.manageCategories' });
      expect(screen.queryAllByRole('button', { name: 'resales.addResale' }).length).toBe(0);
      await user.click(categories);
      expect(
        await screen.findByRole('heading', { name: 'resales.manageCategories' }),
      ).toBeVisible();
    },
  );

  test('opens the activities tab after a resale is created', async () => {
    const source = await readSource();

    expect(source).toMatch(
      /if \(created\) \{\s*setSelectedResaleId\(created\.id\);\s*setActiveTab\('activities'\);/,
    );
  });

  test('filters supplier orders from the selected client order option', async () => {
    const source = await readSource();
    expect(source).toMatch(
      /clientOrders\.find\([\s\S]*option\.clientOrderId === resaleForm\.clientOrderId/,
    );
    expect(source).toMatch(/selectedOrderOption\?\.supplierOrders\.map\(\(order\) =>/);
  });

  test('requires initial resale activities when creating a resale', async () => {
    const source = await readSource();
    expect(source).toContain('activities: [createDraftResaleActivity()]');
    expect(source).toContain('resales.initialActivitiesTitle');
    expect(source).toContain('resales.validation.activitiesRequired');
    expect(source).toContain('activities: activityInputs');
  });

  test('returns focus to the category action when its dialog closes', async () => {
    const user = userEvent.setup();
    renderResalesView(
      [],
      [
        'projects.resales.view',
        'projects.resales.create',
        'projects.economics.view',
        'projects.economics.edit',
      ],
    );
    const trigger = screen.getByRole('button', { name: 'resales.manageCategories' });
    trigger.focus();
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('dialog')).toBeVisible();
    const dialog = within(screen.getByRole('dialog'));
    await user.click(dialog.getByLabelText('resales.fields.categoryName'));
    await user.paste('a'.repeat(101));
    await user.click(dialog.getByRole('button', { name: 'common:buttons.create' }));
    expect(dialog.getByText('resales.validation.categoryLimit')).toBeVisible();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('manages resale categories from the header action', async () => {
    const source = await readSource();
    expect(source).toContain('Settings2');
    expect(source).toContain('resales.manageCategories');
    expect(source).toContain('onClick={controller.openCategoryModal}');
    expect(source).toContain('rounded-md border border-border bg-muted/30 p-4');
    expect(source).toContain('flex items-start gap-3');
    expect(source).toContain('className="mt-7"');
  });

  test('keeps create activity rows compact and uses shared date controls', async () => {
    const source = await readSource();
    expect(source).toContain('resales.fields.startDate');
    expect(source).toContain('resales.fields.resaleRevenue');
    expect(source).toContain('resales.fields.resaleCost');
    expect(source).toContain('resales.validation.startDate');
    expect(source).toContain('resales.validation.dueDate');
    expect(source).toContain("t('resales." + "addActivity')");
    expect(source).toContain("t('resales." + "boolean.yes')");
    expect(source).toContain("t('resales." + "boolean.no')");
    expect(source).toContain("updateDraftActivity(row._id, 'dueDate', value)");
    expect(source).toMatch(/id: 'categoryId'[\s\S]*className="min-w-\[130px\]"/);
    expect(source).toMatch(/id: 'categoryId'[\s\S]*searchable=\{false\}/);
    expect(source).not.toContain('type="date"');
    expect(source).not.toContain("t('common:buttons.manage')");
  });

  test('renders all requested resale activity columns', async () => {
    const source = await readSource();
    for (const key of [
      'activityName',
      'billing',
      'category',
      'cost',
      'revenue',
      'released',
      'dueDate',
      'notes',
    ]) {
      expect(source).toContain(`resales.columns.${key}`);
    }
  });

  test('shows localized start and end dates in the resales archive', async () => {
    const source = await readSource();
    expect(source).toContain("header: t('resales." + "columns.startDate')");
    expect(source).toContain("header: t('resales." + "columns.endDate')");
    expect(source).toContain("accessorKey: 'startDate'");
    expect(source).toContain("accessorKey: 'dueDate'");
    expect(source).toContain('formatDateOnlyForLocale(row.startDate, i18n.language)');
    expect(source).toContain('formatDateOnlyForLocale(row.dueDate, i18n.language)');
    expect(source).toContain('formatDateOnlyForLocale(String(value), i18n.language)');
  });

  test('shows supplier cost variance without blocking save', async () => {
    const source = await readSource();
    expect(source).toContain('controller.selectedResale.costVariance');
    expect(source).toContain('resales.' + 'varianceHint');
    expect(source).toContain('Math.abs(controller.selectedResale.costVariance) > 0.009');
  });
});
