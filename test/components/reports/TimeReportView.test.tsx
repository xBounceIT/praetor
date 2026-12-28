import { beforeEach, describe, expect, mock } from 'bun:test';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createInstance } from 'i18next';
import TimeReportView, {
  type TimeReportViewProps,
} from '../../../components/reports/TimeReportView';
import { CurrentUserIdProvider } from '../../../contexts/CurrentUserContext';
import enReports from '../../../locales/en/reports.json';
import itReports from '../../../locales/it/reports.json';

type ReportApi = NonNullable<TimeReportViewProps['reportApi']>;
type SavedViewsApi = NonNullable<TimeReportViewProps['savedViewsApi']>;
type UserCatalogsApi = NonNullable<TimeReportViewProps['userCatalogsApi']>;

import { getLocalDateString } from '../../../utils/date';
import { installI18nMock } from '../../helpers/i18n';
import { reactTest as test } from '../../helpers/reactTest';
import { renderWithActions } from '../../helpers/render';
const render = renderWithActions('reports.time_report.export');

installI18nMock();

const optionsMock = mock();
const generateMock = mock();
const exportCsvMock = mock();
const listViewsMock = mock();
const createViewMock = mock();
const removeViewMock = mock();
const getTrackerCatalogsMock = mock();
const scrollIntoViewMock = mock();
const reportApi = {
  options: optionsMock,
  generate: generateMock,
  exportCsv: exportCsvMock,
} as unknown as ReportApi;
const savedViewsApi = {
  list: listViewsMock,
  create: createViewMock,
  remove: removeViewMock,
} as unknown as SavedViewsApi;
const userCatalogsApi = {
  getTrackerCatalogs: getTrackerCatalogsMock,
} as unknown as UserCatalogsApi;

beforeEach(() => {
  Element.prototype.scrollIntoView =
    scrollIntoViewMock as unknown as typeof Element.prototype.scrollIntoView;
  for (const fn of [
    optionsMock,
    generateMock,
    exportCsvMock,
    listViewsMock,
    createViewMock,
    removeViewMock,
    getTrackerCatalogsMock,
    scrollIntoViewMock,
  ]) {
    fn.mockReset();
  }
  optionsMock.mockResolvedValue({
    editableUserIds: ['u1'],
    users: [
      { id: 'u1', name: 'Alice' },
      { id: 'u2', name: 'Bob' },
    ],
    clients: [],
    projects: [],
    tasks: [],
  });
  listViewsMock.mockResolvedValue([]);
  getTrackerCatalogsMock.mockResolvedValue({ clients: [], projects: [], projectTasks: [] });
  generateMock.mockResolvedValue({
    rows: [],
    matchedEntryCount: 0,
    outputRowCount: 0,
    truncated: false,
    totals: { duration: 0, cost: null },
  });
});

const renderView = (permissions: string[]) =>
  render(
    <CurrentUserIdProvider userId="u1">
      <TimeReportView
        permissions={permissions}
        currency="€"
        startOfWeek="Monday"
        onUpdateEntry={mock()}
        onAddCustomTask={mock()}
        reportApi={reportApi}
        userCatalogsApi={userCatalogsApi}
        savedViewsApi={savedViewsApi}
        currentUserId="u1"
      />
    </CurrentUserIdProvider>,
  );

describe('TimeReportView', () => {
  test('waits for favorites with the module spinner before showing the filters', async () => {
    const favorites = Promise.withResolvers<[]>();
    listViewsMock.mockReturnValueOnce(favorites.promise);
    renderView(['reports.time_report.view']);
    expect(document.querySelector('.fa-circle-notch.fa-spin')).toBeInTheDocument();
    await act(async () => favorites.resolve([]));
    expect(screen.getByText('timeReport.filters.title')).toBeInTheDocument();
    expect(document.querySelector('.fa-circle-notch.fa-spin')).toBeNull();
  });

  for (const [lng, reports, labels] of [
    ['it', itReports, ['0 registrazioni', '1 registrazione', '2 registrazioni']],
    ['en', enReports, ['0 entries', '1 entry', '2 entries']],
  ] as const) {
    test(`names the favorite, period and each grouping level in ${lng}`, async () => {
      const i18n = createInstance();
      const t = await i18n.init({ lng, resources: { [lng]: { translation: reports } } });
      mock.module('react-i18next', () => ({ useTranslation: () => ({ t, i18n }) }));
      try {
        renderView(['reports.time_report.view']);
        const { favorites, filters, groups, periods } = reports.timeReport;
        await screen.findByText(filters.title);
        const selector = (name: string) => screen.getByRole('combobox', { name });
        expect(selector(favorites.select)).toHaveTextContent(favorites.none);
        expect(selector(filters.period)).toHaveTextContent(periods.this_month);
        const groupLabel = lng === 'it' ? 'Livello di raggruppamento' : 'Grouping level';
        for (const level of [1, 2, 3]) {
          expect(selector(`${groupLabel} ${level}`)).toHaveTextContent(groups.none);
        }
      } finally {
        installI18nMock();
      }
    });

    for (const [count, label] of labels.entries()) {
      test(`shows “${label}” for the matched entries in ${lng}`, async () => {
        const i18n = createInstance();
        const t = await i18n.init({ lng, resources: { [lng]: { translation: reports } } });
        mock.module('react-i18next', () => ({ useTranslation: () => ({ t, i18n }) }));
        try {
          const rows = count ? [{ kind: 'subtotal', label: 'Acme', duration: count }] : [];
          generateMock.mockResolvedValue({
            rows,
            matchedEntryCount: count,
            outputRowCount: rows.length,
            truncated: false,
            totals: { duration: count, cost: null },
          });
          renderView(['reports.time_report.view']);
          fireEvent.click(await screen.findByText(reports.timeReport.actions.generate));
          const results = await screen.findByTestId('time-report-results');
          expect(within(results).getByText(label)).toBeTruthy();
          expect(results).not.toHaveTextContent(reports.timeReport.results.totalCost);
        } finally {
          installI18nMock();
        }
      });
    }
  }

  test('preserves the next favorite name while a save is pending', async () => {
    const pending = Promise.withResolvers<void>();
    createViewMock.mockReturnValueOnce(pending.promise).mockResolvedValueOnce({});
    renderView(['reports.time_report.view']);
    const name = await screen.findByLabelText('timeReport.favorites.name');
    fireEvent.change(name, { target: { value: 'First' } });
    fireEvent.click(screen.getByText('timeReport.favorites.save'));
    await waitFor(() => expect(createViewMock).toHaveBeenCalledTimes(1));
    fireEvent.change(name, { target: { value: 'Next' } });
    await act(async () => pending.resolve());
    expect(name).toHaveValue('Next');
    fireEvent.click(screen.getByText('timeReport.favorites.save'));
    await waitFor(() => expect(name).toHaveValue(''));
    expect(createViewMock.mock.calls[1][0].name).toBe('Next');
  });

  test('keeps the current report options when a superseded request finishes last', async () => {
    const user = userEvent.setup();
    const options = (name: string): Awaited<ReturnType<ReportApi['options']>> => ({
      editableUserIds: ['u1'],
      users: [],
      projects: [],
      tasks: [],
      clients: [{ id: 'c1', name }],
    });
    let finishFirst!: (result: ReturnType<typeof options>) => void;
    const firstResult = new Promise<ReturnType<typeof options>>((resolve) => {
      finishFirst = resolve;
    });
    const view = (api: ReportApi) => (
      <TimeReportView
        currentUserId="u1"
        permissions={['reports.time_report.view']}
        currency="€"
        startOfWeek="Monday"
        onUpdateEntry={mock()}
        onAddCustomTask={mock()}
        savedViewsApi={savedViewsApi}
        userCatalogsApi={userCatalogsApi}
        reportApi={api}
      />
    );
    const { rerender } = render(view({ ...reportApi, options: () => firstResult }));
    rerender(view({ ...reportApi, options: async () => options('Current client') }));
    const chooseClient = await screen.findByRole('button', {
      name: 'timeReport.filters.allClients',
    });
    await act(async () => {
      finishFirst(options('Previous client'));
    });
    await user.click(chooseClient);
    const choices = within(screen.getByRole('dialog'));
    expect(Boolean(choices.queryByText('Previous client'))).toBe(false);
    expect(choices.getByText('Current client')).toBeTruthy();
  });

  test('renders the table without a redundant results card and scrolls to it', async () => {
    renderView(['reports.time_report.view']);

    fireEvent.click(await screen.findByText('timeReport.actions.generate'));

    const results = await screen.findByTestId('time-report-results');
    expect(screen.queryByTestId('time-report-results-section')).toBeNull();
    expect(results).not.toHaveAttribute('data-slot', 'card');
    expect(results.querySelector(':scope > [data-slot="card-header"]')).toBeNull();
    await waitFor(() =>
      expect(scrollIntoViewMock).toHaveBeenCalledWith({
        behavior: 'smooth',
        block: 'start',
      }),
    );
  });

  test('suspends table filters only while the generated report is grouped', async () => {
    const user = userEvent.setup();
    const details = [
      { kind: 'detail', clientName: 'Acme', duration: 1, notes: 'First entry' },
      { kind: 'detail', clientName: 'Beta', duration: 2, notes: 'Second entry' },
    ];
    const report = {
      rows: details,
      matchedEntryCount: 2,
      outputRowCount: 2,
      truncated: false,
      totals: { duration: 3, cost: null },
    };
    generateMock
      .mockResolvedValueOnce(report)
      .mockResolvedValueOnce({
        ...report,
        rows: [...details, { kind: 'subtotal', label: 'Day total', duration: 3 }],
        outputRowCount: 3,
      })
      .mockResolvedValue(report);
    renderView(['reports.time_report.view']);
    const generate = await screen.findByText('timeReport.actions.generate');
    await user.click(generate);
    await user.click(await screen.findByLabelText('table.filters timeReport.columns.client'));
    await user.click(screen.getByRole('menuitemcheckbox', { name: 'Acme' }));
    await user.keyboard('{Escape}');
    expect(screen.getByRole('button', { name: 'table.clearFilters' })).toBeInTheDocument();
    const group = screen.getAllByRole('combobox', { name: 'timeReport.groups.level' })[0];
    await user.click(group);
    await user.click(screen.getByRole('option', { name: 'timeReport.columns.date' }));
    expect(screen.queryByText('Second entry')).toBeNull();

    await user.click(generate);
    expect(await screen.findByText('Day total')).toBeInTheDocument();
    expect(screen.getByText('First entry')).toBeInTheDocument();
    expect(screen.getByText('Second entry')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'table.clearFilters' })).toBeNull();

    await user.click(group);
    await user.click(screen.getByRole('option', { name: 'timeReport.groups.none' }));
    await user.click(generate);
    expect(screen.queryByText('Day total')).toBeNull();
    expect(screen.getByText('First entry')).toBeInTheDocument();
    expect(screen.queryByText('Second entry')).toBeNull();
  });

  test('keeps report-wide totals beside pagination even for partial results', async () => {
    generateMock.mockResolvedValue({
      rows: [{ kind: 'subtotal', label: 'Acme', duration: 2, cost: 130 }],
      matchedEntryCount: 5,
      outputRowCount: 1,
      truncated: true,
      totals: { duration: 11.5, cost: 747.5 },
    });
    renderView(['reports.time_report.view', 'reports.cost.view', 'projects.economics.view']);
    fireEvent.click(await screen.findByText('timeReport.columns.cost'));
    fireEvent.click(await screen.findByText('timeReport.actions.generate'));
    const results = await screen.findByTestId('time-report-results');
    expect(results).toHaveTextContent('timeReport.results.totalDuration: 11:30');
    expect(results).toHaveTextContent(/timeReport.results.totalCost: 747[.,]50 €/);
    expect(results).toHaveTextContent('1 / 1');
  });

  test('defers revoking the CSV object URL until after the download click', async () => {
    const createObjectUrl = mock(() => 'blob:time-report');
    const revokeObjectUrl = mock(() => undefined);
    const anchorClick = mock(() => undefined);
    const previousCreateObjectUrl = URL.createObjectURL;
    const previousRevokeObjectUrl = URL.revokeObjectURL;
    const previousAnchorClick = HTMLAnchorElement.prototype.click;
    let resolveExport: ((blob: Blob) => void) | undefined;

    URL.createObjectURL = createObjectUrl;
    URL.revokeObjectURL = revokeObjectUrl;
    HTMLAnchorElement.prototype.click = anchorClick;
    exportCsvMock.mockImplementation(
      () =>
        new Promise<Blob>((resolve) => {
          resolveExport = resolve;
        }),
    );

    try {
      renderView(['reports.time_report.view', 'reports.time_report.export']);
      fireEvent.click(await screen.findByText('timeReport.actions.generate'));
      await waitFor(() => expect(generateMock).toHaveBeenCalledTimes(1));

      fireEvent.click(await screen.findByText('table.export'));
      await waitFor(() => expect(exportCsvMock).toHaveBeenCalledTimes(1));
      await act(async () => {
        resolveExport?.(new Blob(['csv']));
        await Promise.resolve();
      });

      expect(createObjectUrl).toHaveBeenCalledTimes(1);
      expect(anchorClick).toHaveBeenCalledTimes(1);
      expect(revokeObjectUrl).not.toHaveBeenCalled();
      await new Promise((resolve) => setTimeout(resolve, 5));
      expect(revokeObjectUrl).toHaveBeenCalledWith('blob:time-report');
    } finally {
      URL.createObjectURL = previousCreateObjectUrl;
      URL.revokeObjectURL = previousRevokeObjectUrl;
      HTMLAnchorElement.prototype.click = previousAnchorClick;
    }
  });

  test('uses LDAP-style cards arranged as vertical sections', async () => {
    renderView(['reports.time_report.view']);

    await screen.findByText('timeReport.filters.title');

    const layout = screen.getByTestId('time-report-layout');
    expect(layout).toHaveClass('max-w-5xl', 'space-y-8');

    const sectionIds = [
      'time-report-favorites-section',
      'time-report-filters-section',
      'time-report-fields-section',
      'time-report-groups-section',
    ];
    const sections = sectionIds.map((id) => screen.getByTestId(id));

    expect(
      Array.from(layout.children)
        .filter((element) => sectionIds.includes(element.getAttribute('data-testid') ?? ''))
        .map((element) => element.getAttribute('data-testid')),
    ).toEqual(sectionIds);

    for (const section of sections) {
      expect(section).toHaveClass('border-border', 'bg-background', 'py-0');
      expect(section.querySelector('[data-slot="card-header"]')).toHaveClass(
        'border-b',
        'bg-muted/40',
      );
    }
  });

  test('defaults to the current month and forces self without multi-user scope', async () => {
    renderView(['reports.time_report.view']);

    await screen.findByText('timeReport.filters.title');
    expect(screen.queryByText('timeReport.filters.users')).toBeNull();

    fireEvent.click(screen.getByText('timeReport.actions.generate'));

    await waitFor(() => expect(generateMock).toHaveBeenCalledTimes(1));
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    expect(generateMock.mock.calls[0]?.[0]).toMatchObject({
      periodPreset: 'this_month',
      fromDate: getLocalDateString(monthStart),
      toDate: getLocalDateString(monthEnd),
      userIds: ['u1'],
      fields: ['client', 'project', 'task', 'duration', 'note'],
    });
  });

  test('shows multi-user and cost controls only with their permissions', async () => {
    renderView([
      'reports.time_report.view',
      'reports.time_report_all.view',
      'reports.cost.view',
      'projects.economics.view',
    ]);

    await screen.findByText('timeReport.filters.title');
    expect(screen.getByText('timeReport.filters.users')).toBeTruthy();
    expect(screen.getByText('timeReport.columns.cost')).toBeTruthy();
  });
  test('searches clients and limits the project filter to all or one project', async () => {
    const user = userEvent.setup();
    optionsMock.mockResolvedValue({
      editableUserIds: ['u1'],
      users: [{ id: 'u1', name: 'Alice' }],
      clients: [
        { id: 'c1', name: 'Acme' },
        { id: 'c2', name: 'Beta' },
      ],
      projects: [
        { id: 'p1', name: 'Migration', clientId: 'c1' },
        { id: 'p1', name: 'Migration', clientId: 'c2' },
        { id: 'p2', name: 'Portal', clientId: 'c2' },
      ],
      tasks: [],
    });
    renderView(['reports.time_report.view']);

    await user.click(await screen.findByRole('button', { name: 'timeReport.filters.allProjects' }));
    const projectDialog = screen.getByRole('dialog');
    expect(within(projectDialog).getAllByText('Migration')).toHaveLength(1);
    await user.click(within(projectDialog).getByText('timeReport.filters.allProjects'));

    await user.click(await screen.findByRole('button', { name: 'timeReport.filters.allClients' }));
    await user.type(screen.getByPlaceholderText('select.search'), 'beta');
    expect(screen.queryByText('Acme')).toBeNull();
    await user.click(screen.getByText('Beta'));

    await user.click(screen.getByRole('button', { name: 'timeReport.filters.allProjects' }));
    expect(screen.queryByRole('button', { name: 'select.selectAll' })).toBeNull();
    await user.click(screen.getByText('Migration'));
    await user.click(screen.getByRole('button', { name: 'Migration' }));
    await user.click(screen.getByText('Portal'));
    await user.click(screen.getByText('timeReport.actions.generate'));

    await waitFor(() => expect(generateMock).toHaveBeenCalledTimes(1));
    expect(generateMock.mock.calls[0]?.[0]).toMatchObject({
      clientId: 'c2',
      projectIds: ['p2'],
    });

    await user.click(screen.getByRole('button', { name: 'Portal' }));
    await user.click(screen.getByText('timeReport.filters.allProjects'));
    await user.click(screen.getByText('timeReport.actions.generate'));

    await waitFor(() => expect(generateMock).toHaveBeenCalledTimes(2));
    expect(generateMock.mock.calls[1]?.[0]).toMatchObject({ projectIds: [] });
  });

  test('shows the edit action in the row actions menu for an owned detail entry', async () => {
    const user = userEvent.setup();
    generateMock.mockResolvedValue({
      rows: [
        {
          key: 'detail:e1',
          kind: 'detail',
          groupLevel: null,
          label: null,
          date: '2026-07-10',
          userId: 'u1',
          userName: 'Alice',
          clientId: 'c1',
          clientName: 'Acme',
          projectId: 'p1',
          projectName: 'Portal',
          taskId: null,
          taskName: 'Build',
          notes: null,
          duration: 2,
          cost: null,
          entry: { userId: 'u1' },
        },
      ],
      matchedEntryCount: 1,
      outputRowCount: 1,
      truncated: false,
      totals: { duration: 2, cost: null },
    });

    renderView([
      'reports.time_report.view',
      'timesheets.tracker.view',
      'timesheets.tracker.update',
    ]);
    fireEvent.click(await screen.findByText('timeReport.actions.generate'));

    await user.click(await screen.findByLabelText('table.rowActions'));
    expect(await screen.findByLabelText('timeReport.actions.edit')).toBeTruthy();
  });

  test('hides edit actions for users outside the editable scope', async () => {
    generateMock.mockResolvedValue({
      rows: [
        {
          key: 'detail:e1',
          kind: 'detail',
          groupLevel: null,
          label: null,
          date: '2026-07-10',
          userId: 'u2',
          userName: 'Bob',
          clientId: 'c1',
          clientName: 'Acme',
          projectId: 'p1',
          projectName: 'Portal',
          taskId: null,
          taskName: 'Build',
          notes: null,
          duration: 2,
          cost: null,
          entry: { userId: 'u2' },
        },
      ],
      matchedEntryCount: 1,
      outputRowCount: 1,
      truncated: false,
      totals: { duration: 2, cost: null },
    });

    renderView([
      'reports.time_report.view',
      'timesheets.tracker.view',
      'timesheets.tracker.update',
    ]);
    fireEvent.click(await screen.findByText('timeReport.actions.generate'));

    await screen.findByText('2026-07-10');
    expect(screen.queryByLabelText('timeReport.actions.edit')).toBeNull();
  });

  const openManagedEntry = async () => {
    const user = userEvent.setup();
    optionsMock.mockResolvedValue({
      editableUserIds: ['u1', 'u2'],
      users: [
        { id: 'u1', name: 'Alice' },
        { id: 'u2', name: 'Bob' },
      ],
      clients: [],
      projects: [],
      tasks: [],
    });
    generateMock.mockResolvedValue({
      rows: [
        {
          key: 'detail:e1',
          kind: 'detail',
          groupLevel: null,
          label: null,
          date: '2026-07-10',
          userId: 'u2',
          userName: 'Bob',
          clientId: 'c1',
          clientName: 'Acme',
          projectId: 'p1',
          projectName: 'Portal',
          taskId: null,
          taskName: 'Build',
          notes: null,
          duration: 2,
          cost: null,
          entry: {
            id: 'e1',
            userId: 'u2',
            date: '2026-07-10',
            clientId: 'c1',
            clientName: 'Acme',
            projectId: 'p1',
            projectName: 'Portal',
            task: 'Build',
            taskId: 't1',
            notes: null,
            duration: 2,
            hourlyCost: 0,
            cost: 0,
            isPlaceholder: false,
            location: 'remote',
            createdAt: 1,
            version: 1,
          },
        },
      ],
      matchedEntryCount: 1,
      outputRowCount: 1,
      truncated: false,
      totals: { duration: 2, cost: null },
    });

    renderView([
      'reports.time_report.view',
      'reports.time_report_all.view',
      'timesheets.tracker.view',
      'timesheets.tracker.update',
    ]);
    fireEvent.click(await screen.findByText('timeReport.actions.generate'));

    await user.click(await screen.findByLabelText('table.rowActions'));
    await user.click(await screen.findByLabelText('timeReport.actions.edit'));
    await waitFor(() => expect(getTrackerCatalogsMock).toHaveBeenCalled());
    return user;
  };

  test('shows the standard row actions menu for a managed user entry', async () => {
    await openManagedEntry();
    expect(getTrackerCatalogsMock.mock.calls[0]?.[0]).toBe('u2');
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });

  test('a late catalog response cannot reopen a dismissed entry editor', async () => {
    const first =
      Promise.withResolvers<Awaited<ReturnType<UserCatalogsApi['getTrackerCatalogs']>>>();
    getTrackerCatalogsMock.mockReturnValueOnce(first.promise);
    const user = await openManagedEntry();
    await user.click(await screen.findByLabelText('table.rowActions'));
    await user.click(await screen.findByLabelText('timeReport.actions.edit'));
    await screen.findByRole('dialog');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryAllByRole('dialog').length).toBe(0));
    await act(async () => {
      first.resolve({ clients: [], projects: [], projectTasks: [] });
      await first.promise;
    });
    expect(screen.queryAllByRole('dialog').length).toBe(0);
  });
});
