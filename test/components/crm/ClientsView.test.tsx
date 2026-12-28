import { beforeEach, describe, expect, mock, spyOn, test } from 'bun:test';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Workbook, type Worksheet } from 'exceljs';
import { createInstance } from 'i18next';
import type { ComponentProps } from 'react';
import enCommon from '../../../locales/en/common.json';
import enCrm from '../../../locales/en/crm.json';
import itCommon from '../../../locales/it/common.json';
import itCrm from '../../../locales/it/crm.json';
import { viewsApi } from '../../../services/api/views';
import type {
  BulkClientCreateResponse,
  Client,
  ClientProfileOption,
  ClientProfileOptionsByCategory,
} from '../../../types';
import {
  buildClientImportDefinition,
  CLIENT_IMPORT_FIELDS,
} from '../../../utils/clientImportWorkbook';
import {
  buildImportWorkbook,
  IMPORT_FIRST_DATA_ROW,
  IMPORT_WORKSHEET_NAME,
} from '../../../utils/entityImportWorkbook';
import { installI18nMock } from '../../helpers/i18n';
import { LineDeleteConfirmStub } from '../../helpers/lineItemDeleteConfirm';
import { clearSpyStateAfterAll } from '../../helpers/mockCleanup.ts';
import { render } from '../../helpers/render';
import { toastMock } from '../../helpers/toastMock';
import {
  expectSourceContainsAll,
  expectSourceOmitsAll,
  readComponentSource,
} from '../modalStylingTestUtils';

installI18nMock();
spyOn(viewsApi, 'list').mockResolvedValue([]);

const emptyProfileOptions: ClientProfileOptionsByCategory = {
  sector: [],
  numberOfEmployees: [],
  revenue: [],
  officeCountRange: [],
};

const listAllProfileOptions = mock(async () => emptyProfileOptions);
const toastError = mock(() => undefined);
const toastSuccess = mock(() => undefined);

const profileOption: ClientProfileOption = {
  id: 'option-1',
  category: 'sector',
  value: 'Manufacturing',
  sortOrder: 0,
  usageCount: 0,
};

// Bun shares module mocks across suites. Bind the same confirmation fixture in isolation.
mock.module('../../../components/shared/DeleteConfirmModal', () => ({
  default: LineDeleteConfirmStub,
}));

mock.module('../../../services/api', () => ({
  default: {
    clients: {
      listAllProfileOptions,
      listClassifications: async () => [
        { id: 'lead', name: 'Lead', isDefault: true },
        { id: 'partner', name: 'Partner', isDefault: false },
        ...Array.from({ length: 9 }, (_, index) => ({
          id: 'test-' + index,
          name: 'Test ' + index,
          isDefault: false,
        })),
      ],
      saveClassification: async (name: string, id?: string) => ({
        id: id ?? 'new',
        name,
        isDefault: id === 'lead',
      }),
      deleteClassification: async () => undefined,
    },
  },
}));

mock.module('../../../utils/toast', () =>
  toastMock({
    toastError,
    toastSuccess,
  }),
);

clearSpyStateAfterAll();

const ClientsView = (await import('../../../components/CRM/ClientsView')).default;

const renderClientsView = (overrides: Partial<ComponentProps<typeof ClientsView>> = {}) => {
  const props: ComponentProps<typeof ClientsView> = {
    clients: [],
    onAddClient: mock(async () => {}),
    onAddClientsBulk: mock(async () => ({
      summary: { total: 0, succeeded: 0, failed: 0 },
      results: [],
    })),
    onUpdateClient: mock(async () => {}),
    onDeleteClient: mock(async () => {}),
    onCreateClientProfileOption: mock(async () => profileOption),
    onUpdateClientProfileOption: mock(async () => profileOption),
    onDeleteClientProfileOption: mock(async () => {}),
    permissions: [
      'crm.clients.view',
      'crm.clients.create',
      'crm.clients.import',
      'crm.clients.options',
      'crm.clients.classify',
      'crm.clients.add_classification',
      'crm.clients.rename_classification',
      'crm.clients.remove_classification',
      'crm.clients.update',
    ],
    ...overrides,
  };

  render(<ClientsView {...props} />);
  return props;
};

const openAddClientModal = async () => {
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'crm:clients.addClient' }));
  await screen.findByText('crm:clients.identifyingData');
  return user;
};

const fillRequiredClientFields = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.type(screen.getByPlaceholderText('crm:clients.clientCodePlaceholder'), 'ACME');
  await user.type(screen.getByPlaceholderText('crm:clients.namePlaceholder'), 'Acme Srl');
  await user.type(
    screen.getByPlaceholderText('crm:clients.fiscalCodePlaceholder'),
    'IT12345678901',
  );
};

const submitClientForm = async (user: ReturnType<typeof userEvent.setup>) => {
  const submitButton = document.querySelector('button[type="submit"]');
  if (!(submitButton instanceof HTMLElement)) {
    throw new Error('Could not find client form submit button');
  }
  await user.click(submitButton);
};

const openClientCreationMenu = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByRole('button', { name: 'crm:clients.bulk.addOptions' }));
};

const workbookTranslator = (key: string) => key;

const requireWorksheet = (workbook: Workbook, name: string): Worksheet => {
  const worksheet = workbook.getWorksheet(name);
  if (!worksheet) throw new Error(`Missing worksheet ${name}`);
  return worksheet;
};

const makeClientWorkbookFile = async (
  rows: Array<Partial<Record<(typeof CLIENT_IMPORT_FIELDS)[number], string>>> = [],
  mutate?: (workbook: Workbook) => void,
) => {
  const workbook = await buildImportWorkbook(
    new Workbook(),
    buildClientImportDefinition(emptyProfileOptions, workbookTranslator),
  );
  const worksheet = requireWorksheet(workbook, IMPORT_WORKSHEET_NAME);
  rows.forEach((row, rowIndex) => {
    for (const [field, value] of Object.entries(row)) {
      const column = CLIENT_IMPORT_FIELDS.indexOf(field as (typeof CLIENT_IMPORT_FIELDS)[number]);
      if (column >= 0)
        worksheet.getCell(IMPORT_FIRST_DATA_ROW + rowIndex, column + 1).value = value;
    }
  });
  mutate?.(workbook);
  const buffer = await workbook.xlsx.writeBuffer();
  return new File([buffer as unknown as BlobPart], 'praetor-clients-import.xlsx', {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
};

describe('<ClientsView /> address columns', () => {
  for (const [lng, common, crm] of [
    ['it', itCommon, itCrm],
    ['en', enCommon, enCrm],
  ] as const) {
    test(`distinguishes the full address and optional street in ${lng}`, async () => {
      localStorage.clear();
      const user = userEvent.setup();
      const i18n = createInstance();
      const t = await i18n.init({
        lng,
        defaultNS: 'common',
        resources: { [lng]: { common, crm } },
      });
      mock.module('react-i18next', () => ({ useTranslation: () => ({ t, i18n }) }));
      try {
        const address = 'Via Esempio 12, 20100 Milano';
        const addressLine = 'Via Esempio';
        renderClientsView({ clients: [{ id: 'demo', name: 'Demo', address, addressLine }] });

        expect(screen.getByRole('cell', { name: address })).toBeVisible();
        expect(screen.queryByRole('cell', { name: addressLine })).toBeNull();
        await user.click(screen.getByRole('button', { name: common.table.columnSettings }));
        const labels = screen.getAllByRole('menuitemcheckbox').map((item) => item.textContent);
        expect(new Set(labels).size).toBe(labels.length);
        await user.click(screen.getByRole('menuitemcheckbox', { name: crm.clients.streetAddress }));
        await user.keyboard('{Escape}');

        expect(screen.getByText(crm.clients.tableHeaders.address)).toHaveAttribute(
          'data-column-header-label',
          'address',
        );
        expect(screen.getByText(crm.clients.streetAddress)).toHaveAttribute(
          'data-column-header-label',
          'addressLine',
        );
        expect(screen.getByRole('cell', { name: address })).toBeVisible();
        expect(screen.getByRole('cell', { name: addressLine })).toBeVisible();
      } finally {
        installI18nMock();
      }
    });
  }
});

describe('client classifications', () => {
  beforeEach(() => localStorage.clear());

  test('hides classification data and controls without CRM detail access', async () => {
    renderClientsView({
      permissions: ['crm.clients_all.view', 'crm.clients.create', 'crm.clients.update'],
      clients: [{ id: 'a', name: 'Acme', classificationId: 'partner', classification: 'Partner' }],
    });
    expect(screen.getByText('Acme')).toBeVisible();
    expect(screen.queryAllByText('Partner').length).toBe(0);
    expect(
      screen.queryByRole('button', { name: 'crm:clients.configuration' }),
    ).not.toBeInTheDocument();
    await openAddClientModal();
    expect(
      screen.queryByRole('combobox', { name: /crm:clients.classification/ }),
    ).not.toBeInTheDocument();
  });

  test('editing customers alone cannot change classifications or manage the catalog', async () => {
    renderClientsView({
      permissions: ['crm.clients.view', 'crm.clients.create', 'crm.clients.update'],
    });
    expect(screen.queryByRole('button', { name: 'crm:clients.configuration' })).toBeNull();
    await openAddClientModal();
    expect(screen.queryByRole('combobox', { name: /crm:clients.classification/ })).toBeNull();
  });

  test('uses one configured classification and sends its ID on create', async () => {
    const props = renderClientsView({
      permissions: ['crm.clients.view', 'crm.clients.create', 'crm.clients.classify'],
    });
    expect(screen.queryByRole('button', { name: 'crm:clients.configuration' })).toBeNull();
    const user = await openAddClientModal();
    const select = await screen.findByRole('combobox', { name: /crm:clients.classification/ });
    await waitFor(() => expect(select).toHaveTextContent('Lead'));
    await user.click(select);
    await user.click(await screen.findByRole('option', { name: 'Partner' }));
    await fillRequiredClientFields(user);
    await submitClientForm(user);
    expect(props.onAddClient).toHaveBeenCalledWith(
      expect.objectContaining({ classificationId: 'partner' }),
    );
  });

  test('keeps the draft in filtered results, protects the default and reflects renames immediately', async () => {
    renderClientsView({
      clients: [
        { id: 'a', name: 'Acme', classificationId: 'partner', classification: 'Partner' },
        { id: 'b', name: 'Beta', classificationId: 'lead', classification: 'Lead' },
      ],
    });
    const user = userEvent.setup();
    const actions = within(document.querySelector('[data-slot="page-action-row"]') as HTMLElement);
    const configure = actions.getByRole('button', { name: 'crm:clients.configuration' });
    expect(configure.closest('[data-slot="page-action-row"]')).toContainElement(
      screen.getByRole('button', { name: 'crm:clients.addClient' }),
    );
    await waitFor(() => expect(configure.hasAttribute('disabled')).toBe(false));
    await user.click(
      screen.getByRole('button', { name: 'table.filters crm:clients.classification' }),
    );
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Partner' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByText('Beta')).toBeNull();
    await user.click(configure);
    const modal = within(await screen.findByRole('dialog'));
    expect(modal.getAllByRole('tab')).toHaveLength(1);
    const row = (name: string) => within(modal.getByText(name).closest('li') as HTMLElement);
    expect(row('Lead').getByRole('button', { name: 'common:buttons.delete' })).toBeDisabled();
    await user.click(modal.getByRole('button', { name: 'common:buttons.next' }));
    expect(modal.getAllByRole('listitem')).toHaveLength(1);
    await user.click(modal.getByRole('button', { name: 'common:buttons.add' }));
    expect(modal.getAllByRole('listitem').length).toBe(10);
    expect(modal.getByRole('textbox')).toHaveFocus();
    await user.click(modal.getByRole('button', { name: 'common:buttons.cancel' }));
    expect(modal.getAllByRole('listitem').length).toBe(1);
    expect(modal.getByText('Test 8')).toBeVisible();
    const search = modal.getByRole('searchbox');
    fireEvent.change(search, { target: { value: 'zz' } });
    expect(modal.queryByText('Lead')).toBeNull();
    await user.click(modal.getByRole('button', { name: 'common:buttons.add' }));
    const draft = modal.getByRole('textbox');
    expect(draft).toHaveFocus();
    fireEvent.change(draft, { target: { value: 'Prospect' } });
    fireEvent.change(search, { target: { value: '' } });
    expect(draft).toHaveValue('Prospect');
    await user.click(modal.getByRole('button', { name: 'common:buttons.save' }));
    await modal.findByText('Prospect');
    await user.click(row('Prospect').getByRole('button', { name: 'common:buttons.delete' }));
    await screen.findByText('crm:clients.deleteClassification');
    expect(modal.getByText('Prospect')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('line-delete-cancel'));
    expect(modal.getByText('Prospect')).toBeInTheDocument();
    await user.click(row('Prospect').getByRole('button', { name: 'common:buttons.delete' }));
    fireEvent.click(screen.getByTestId('line-delete-confirm-btn'));
    await waitFor(() => expect(modal.queryByText('Prospect') === null).toBe(true));
    await user.click(row('Partner').getByRole('button', { name: 'common:buttons.edit' }));
    const rename = modal.getByRole('textbox');
    fireEvent.change(rename, { target: { value: 'Referral' } });
    await user.keyboard('{Enter}');
    await modal.findByText('Referral');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog') === null).toBe(true));
    expect(screen.getByText('Referral')).toBeVisible();
    expect(screen.queryByText('Beta')).toBeNull();
  });
});

describe('<ClientsView /> bulk creation actions', () => {
  beforeEach(() => {
    localStorage.clear();
    listAllProfileOptions.mockClear();
    toastError.mockClear();
    toastSuccess.mockClear();
    window.ExcelJS = { Workbook };
  });

  test('renders an accessible split button with create permission', async () => {
    const user = userEvent.setup();
    renderClientsView();

    const addClient = screen.getByRole('button', { name: 'crm:clients.addClient' });
    const moreOptions = screen.getByRole('button', { name: 'crm:clients.bulk.addOptions' });
    const splitButton = addClient.closest('[data-slot="button-group"]');
    expect(splitButton).toContainElement(moreOptions);
    expect(splitButton?.closest('[data-slot="page-action-row"]')).toBeVisible();
    expect(screen.queryByRole('tablist')).toBeNull();
    await openClientCreationMenu(user);
    expect(
      screen.getByRole('menuitem', { name: 'crm:clients.bulk.addMultiple' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('menuitem', { name: 'crm:clients.bulk.importExcel' }),
    ).toBeInTheDocument();
  });

  test('hides every creation action without create permission', async () => {
    renderClientsView({ permissions: ['crm.clients.view'] });
    expect(
      await screen.findByRole('heading', { name: 'crm:clients.title', level: 1 }),
    ).toBeVisible();
    expect(document.querySelector('[data-slot="page-action-row"]')).toBeNull();
    expect(screen.queryByRole('button', { name: 'crm:clients.addClient' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'crm:clients.bulk.addOptions' }),
    ).not.toBeInTheDocument();
  });

  test('opens a non-hideable horizontal table with add and remove row actions', async () => {
    const user = userEvent.setup();
    renderClientsView();
    await openClientCreationMenu(user);
    await user.click(screen.getByRole('menuitem', { name: 'crm:clients.bulk.addMultiple' }));

    const dialog = await screen.findByRole('dialog', { name: 'crm:clients.bulk.title' });
    const source = await readComponentSource('CRM/ClientBulkCreateDialogs.tsx');
    expect(source).toContain('allowColumnHiding={false}');
    expect(source).toContain("aria-label={t('crm:clients.bulk.removeRow')}");
    expect(source).toContain('candidate._rowId !== row._rowId');
    expect(
      within(dialog).getAllByPlaceholderText('crm:clients.clientCodePlaceholder'),
    ).toHaveLength(1);

    await user.click(within(dialog).getByRole('button', { name: 'crm:clients.bulk.addRow' }));
    expect(
      within(dialog).getAllByPlaceholderText('crm:clients.clientCodePlaceholder'),
    ).toHaveLength(2);
    expect(
      within(dialog).getAllByRole('combobox', { name: /crm:clients.clientType/ }),
    ).toHaveLength(2);
    expect(within(dialog).getAllByRole('button', { name: /crm:clients.sector, / })).toHaveLength(2);
  });

  test('keeps only failed rows, displays cell errors, and closes after the retry succeeds', async () => {
    const createdClient = {
      id: 'c-created',
      name: 'Alpha',
      clientCode: 'CLI-1',
      fiscalCode: 'IT1',
      type: 'company' as const,
      contacts: [],
      isDisabled: false,
      totalSentQuotes: 0,
      totalAcceptedOrders: 0,
    };
    const createBulk = mock()
      .mockResolvedValueOnce({
        summary: { total: 2, succeeded: 1, failed: 1 },
        results: [
          { index: 0, success: true, client: createdClient },
          {
            index: 1,
            success: false,
            errors: [{ field: 'name', code: 'required', message: 'name is required' }],
          },
        ],
      })
      .mockResolvedValueOnce({
        summary: { total: 1, succeeded: 1, failed: 0 },
        results: [{ index: 0, success: true, client: { ...createdClient, id: 'c-retried' } }],
      });
    const user = userEvent.setup();
    renderClientsView({ onAddClientsBulk: createBulk });
    await openClientCreationMenu(user);
    await user.click(screen.getByRole('menuitem', { name: 'crm:clients.bulk.addMultiple' }));
    const dialog = await screen.findByRole('dialog', { name: 'crm:clients.bulk.title' });
    await user.click(within(dialog).getByRole('button', { name: 'crm:clients.bulk.addRow' }));

    const codes = within(dialog).getAllByPlaceholderText('crm:clients.clientCodePlaceholder');
    const names = within(dialog).getAllByPlaceholderText('crm:clients.namePlaceholder');
    const fiscalCodes = within(dialog).getAllByPlaceholderText('crm:clients.fiscalCodePlaceholder');
    fireEvent.change(codes[0], { target: { value: 'CLI-1' } });
    fireEvent.change(names[0], { target: { value: 'Alpha' } });
    fireEvent.change(fiscalCodes[0], { target: { value: 'IT1' } });
    fireEvent.change(codes[1], { target: { value: 'CLI-2' } });
    fireEvent.change(fiscalCodes[1], { target: { value: 'IT2' } });
    await user.click(
      within(dialog).getByRole('button', { name: 'crm:clients.bulk.createClients' }),
    );

    await waitFor(() => expect(createBulk).toHaveBeenCalledTimes(1));
    expect(createBulk.mock.calls[0]?.[0]).toEqual([
      expect.objectContaining({ clientCode: 'CLI-1', name: 'Alpha', fiscalCode: 'IT1' }),
      expect.objectContaining({ clientCode: 'CLI-2', fiscalCode: 'IT2' }),
    ]);
    expect(
      within(dialog).getAllByPlaceholderText('crm:clients.clientCodePlaceholder'),
    ).toHaveLength(1);
    expect(within(dialog).getByText('common:validation.required')).toBeInTheDocument();

    fireEvent.change(within(dialog).getByPlaceholderText('crm:clients.namePlaceholder'), {
      target: { value: 'Beta' },
    });
    await user.click(
      within(dialog).getByRole('button', { name: 'crm:clients.bulk.createClients' }),
    );
    await waitFor(() => expect(createBulk).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'crm:clients.bulk.title' }),
      ).not.toBeInTheDocument(),
    );
  });

  test('locks editable bulk rows while a request is in flight', async () => {
    let resolveBulk: ((response: BulkClientCreateResponse) => void) | undefined;
    const createBulk = mock(
      () =>
        new Promise<BulkClientCreateResponse>((resolve) => {
          resolveBulk = resolve;
        }),
    );
    const user = userEvent.setup();
    renderClientsView({ onAddClientsBulk: createBulk });
    await openClientCreationMenu(user);
    await user.click(screen.getByRole('menuitem', { name: 'crm:clients.bulk.addMultiple' }));
    const dialog = await screen.findByRole('dialog', { name: 'crm:clients.bulk.title' });
    fireEvent.change(within(dialog).getByPlaceholderText('crm:clients.clientCodePlaceholder'), {
      target: { value: 'CLI-1' },
    });
    fireEvent.change(within(dialog).getByPlaceholderText('crm:clients.namePlaceholder'), {
      target: { value: 'Alpha' },
    });
    fireEvent.change(within(dialog).getByPlaceholderText('crm:clients.fiscalCodePlaceholder'), {
      target: { value: 'IT1' },
    });

    await user.click(
      within(dialog).getByRole('button', { name: 'crm:clients.bulk.createClients' }),
    );
    await waitFor(() => expect(createBulk).toHaveBeenCalledTimes(1));
    expect(within(dialog).getByPlaceholderText('crm:clients.namePlaceholder')).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'crm:clients.bulk.addRow' })).toBeDisabled();

    await act(async () => {
      resolveBulk?.({
        summary: { total: 1, succeeded: 0, failed: 1 },
        results: [
          {
            index: 0,
            success: false,
            errors: [{ field: 'name', code: 'invalid', message: 'Invalid' }],
          },
        ],
      });
    });
    await waitFor(() =>
      expect(within(dialog).getByPlaceholderText('crm:clients.namePlaceholder')).toBeEnabled(),
    );
  });

  test('Excel dialog shows the protected template contract and fetches fresh profile values on download', async () => {
    const freshOptions: ClientProfileOptionsByCategory = {
      ...emptyProfileOptions,
      sector: [{ ...profileOption, value: 'Fresh sector' }],
    };
    listAllProfileOptions
      .mockResolvedValueOnce(emptyProfileOptions)
      .mockResolvedValueOnce(freshOptions);
    const createObjectUrl = mock(() => 'blob:client-template');
    const revokeObjectUrl = mock(() => undefined);
    const previousCreateObjectUrl = URL.createObjectURL;
    const previousRevokeObjectUrl = URL.revokeObjectURL;
    const previousAnchorClick = HTMLAnchorElement.prototype.click;
    URL.createObjectURL = createObjectUrl;
    URL.revokeObjectURL = revokeObjectUrl;
    HTMLAnchorElement.prototype.click = mock(() => undefined);
    const user = userEvent.setup();

    try {
      renderClientsView();
      await waitFor(() => expect(listAllProfileOptions).toHaveBeenCalledTimes(1));
      await openClientCreationMenu(user);
      await user.click(screen.getByRole('menuitem', { name: 'crm:clients.bulk.importExcel' }));

      const dialog = await screen.findByRole('dialog', { name: 'crm:clients.bulk.excel.title' });
      const fileInput = within(dialog).getByLabelText('crm:clients.bulk.excel.fileLabel');
      const browseButton = within(dialog).getByRole('button', {
        name: 'crm:clients.bulk.excel.browseButton',
      });
      const openFilePicker = mock(() => undefined);
      Object.defineProperty(fileInput, 'click', { value: openFilePicker });
      expect(fileInput).toHaveClass('hidden');
      expect(within(dialog).getByText('crm:clients.bulk.excel.noFileSelected')).toBeVisible();
      fireEvent.click(browseButton);
      expect(openFilePicker).toHaveBeenCalledTimes(1);
      expect(within(dialog).getByText('crm:clients.bulk.excel.structureTitle')).toBeInTheDocument();
      expect(within(dialog).getByText('clientCode')).toBeInTheDocument();
      expect(within(dialog).getByText('fiscalCode')).toBeInTheDocument();

      await user.click(
        within(dialog).getByRole('button', {
          name: 'crm:clients.bulk.excel.downloadTemplate',
        }),
      );
      await waitFor(() => expect(listAllProfileOptions).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(createObjectUrl).toHaveBeenCalledTimes(1));
      expect(
        within(dialog).getByRole('button', { name: 'crm:clients.bulk.excel.importButton' }),
      ).toBeDisabled();
    } finally {
      URL.createObjectURL = previousCreateObjectUrl;
      URL.revokeObjectURL = previousRevokeObjectUrl;
      HTMLAnchorElement.prototype.click = previousAnchorClick;
    }
  });

  test('does not download a stale client template when the fresh profile request fails', async () => {
    listAllProfileOptions
      .mockResolvedValueOnce(emptyProfileOptions)
      .mockRejectedValueOnce(new Error('profile options unavailable'));
    const createObjectUrl = mock(() => 'blob:stale-client-template');
    const previousCreateObjectUrl = URL.createObjectURL;
    const previousConsoleError = console.error;
    const consoleError = mock(() => undefined);
    URL.createObjectURL = createObjectUrl;
    console.error = consoleError;
    const user = userEvent.setup();

    try {
      renderClientsView();
      await waitFor(() => expect(listAllProfileOptions).toHaveBeenCalledTimes(1));
      await openClientCreationMenu(user);
      await user.click(screen.getByRole('menuitem', { name: 'crm:clients.bulk.importExcel' }));
      const dialog = await screen.findByRole('dialog', { name: 'crm:clients.bulk.excel.title' });

      await user.click(
        within(dialog).getByRole('button', {
          name: 'crm:clients.bulk.excel.downloadTemplate',
        }),
      );

      await waitFor(() => expect(listAllProfileOptions).toHaveBeenCalledTimes(2));
      await waitFor(() =>
        expect(toastError).toHaveBeenCalledWith('crm:clients.bulk.excel.downloadFailed'),
      );
      expect(consoleError).toHaveBeenCalledWith(
        'Failed to load client profile options:',
        expect.any(Error),
      );
      expect(createObjectUrl).not.toHaveBeenCalled();
      expect(
        within(dialog).getByRole('button', { name: 'crm:clients.bulk.excel.downloadTemplate' }),
      ).toBeEnabled();
    } finally {
      URL.createObjectURL = previousCreateObjectUrl;
      console.error = previousConsoleError;
    }
  });

  test('Excel import maps errors to worksheet rows and retries only failed records', async () => {
    const createBulk = mock()
      .mockResolvedValueOnce({
        summary: { total: 2, succeeded: 1, failed: 1 },
        results: [
          {
            index: 0,
            success: true as const,
            client: { id: 'c1', name: 'Alpha', clientCode: 'CLI-1', fiscalCode: 'IT1' },
          },
          {
            index: 1,
            success: false as const,
            errors: [{ field: 'fiscalCode', code: 'duplicate' as const, message: 'Duplicate' }],
          },
        ],
      })
      .mockResolvedValueOnce({
        summary: { total: 1, succeeded: 1, failed: 0 },
        results: [
          {
            index: 0,
            success: true,
            client: { id: 'c2', name: 'Beta', clientCode: 'CLI-2', fiscalCode: 'IT2' },
          },
        ],
      });
    const user = userEvent.setup();
    renderClientsView({ onAddClientsBulk: createBulk });
    await openClientCreationMenu(user);
    await user.click(screen.getByRole('menuitem', { name: 'crm:clients.bulk.importExcel' }));
    const dialog = await screen.findByRole('dialog', { name: 'crm:clients.bulk.excel.title' });
    const file = await makeClientWorkbookFile([
      { fiscalCode: 'IT1', name: 'Alpha', clientCode: 'CLI-1' },
      { fiscalCode: 'IT2', name: 'Beta', clientCode: 'CLI-2' },
    ]);

    fireEvent.change(within(dialog).getByLabelText('crm:clients.bulk.excel.fileLabel'), {
      target: { files: [file] },
    });
    await within(dialog).findByText('crm:clients.bulk.excel.readyTitle');
    const importButton = within(dialog).getByRole('button', {
      name: 'crm:clients.bulk.excel.importButton',
    });
    expect(importButton).toBeEnabled();
    await user.click(importButton);

    await waitFor(() => expect(createBulk).toHaveBeenCalledTimes(1));
    expect(createBulk).toHaveBeenCalledWith([
      { clientCode: 'CLI-1', name: 'Alpha', fiscalCode: 'IT1' },
      { clientCode: 'CLI-2', name: 'Beta', fiscalCode: 'IT2' },
    ]);
    expect(within(dialog).getByText('crm:clients.bulk.excel.resultTitle')).toBeInTheDocument();
    expect(within(dialog).getByText(/crm:clients.bulk.excel.rowLabel/)).toBeInTheDocument();
    expect(importButton).toBeEnabled();
    await user.click(importButton);
    await waitFor(() => expect(createBulk).toHaveBeenCalledTimes(2));
    expect(createBulk.mock.calls[1]?.[0]).toEqual([
      { clientCode: 'CLI-2', name: 'Beta', fiscalCode: 'IT2' },
    ]);
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'crm:clients.bulk.excel.title' }),
      ).not.toBeInTheDocument(),
    );
  });

  test('shows formula-cell errors even when the Excel row is not importable', async () => {
    const user = userEvent.setup();
    renderClientsView();
    await openClientCreationMenu(user);
    await user.click(screen.getByRole('menuitem', { name: 'crm:clients.bulk.importExcel' }));
    const dialog = await screen.findByRole('dialog', { name: 'crm:clients.bulk.excel.title' });
    const file = await makeClientWorkbookFile([], (workbook) => {
      const sheet = requireWorksheet(workbook, IMPORT_WORKSHEET_NAME);
      sheet.getCell(IMPORT_FIRST_DATA_ROW, CLIENT_IMPORT_FIELDS.indexOf('clientCode') + 1).value = {
        formula: 'CONCAT("CLI","-1")',
        result: 'CLI-1',
      };
      sheet.getCell(IMPORT_FIRST_DATA_ROW, CLIENT_IMPORT_FIELDS.indexOf('name') + 1).value = 'Acme';
    });

    fireEvent.change(within(dialog).getByLabelText('crm:clients.bulk.excel.fileLabel'), {
      target: { files: [file] },
    });

    expect(
      await within(dialog).findByText(/crm:clients.bulk.excel.errors.invalidCell/),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: 'crm:clients.bulk.excel.importButton' }),
    ).toBeDisabled();
  });

  test('ignores a stale workbook read when a newer XLSX selection finishes first', async () => {
    let resolveFirstRead: ((source: ArrayBuffer) => void) | undefined;
    const firstFile = await makeClientWorkbookFile([
      { clientCode: 'CLI-1', name: 'First', fiscalCode: 'IT1' },
    ]);
    Object.defineProperty(firstFile, 'arrayBuffer', {
      value: () =>
        new Promise<ArrayBuffer>((resolve) => {
          resolveFirstRead = resolve;
        }),
    });
    const secondFile = await makeClientWorkbookFile([
      { clientCode: 'CLI-2', name: 'Second', fiscalCode: 'IT2' },
    ]);
    const createBulk = mock(async (): Promise<BulkClientCreateResponse> => ({
      summary: { total: 1, succeeded: 1, failed: 0 },
      results: [{ index: 0, success: true, client: { id: 'c2', name: 'Second' } }],
    }));
    const user = userEvent.setup();
    renderClientsView({ onAddClientsBulk: createBulk });
    await openClientCreationMenu(user);
    await user.click(screen.getByRole('menuitem', { name: 'crm:clients.bulk.importExcel' }));
    const dialog = await screen.findByRole('dialog', { name: 'crm:clients.bulk.excel.title' });
    const input = within(dialog).getByLabelText('crm:clients.bulk.excel.fileLabel');

    fireEvent.change(input, { target: { files: [firstFile] } });
    fireEvent.change(input, { target: { files: [secondFile] } });
    await within(dialog).findByText('crm:clients.bulk.excel.readyTitle');
    await act(async () => {
      resolveFirstRead?.(await firstFile.slice().arrayBuffer());
      await Promise.resolve();
    });
    await user.click(
      within(dialog).getByRole('button', { name: 'crm:clients.bulk.excel.importButton' }),
    );

    expect(createBulk).toHaveBeenCalledWith([
      { clientCode: 'CLI-2', name: 'Second', fiscalCode: 'IT2' },
    ]);
  });
});

describe('<ClientsView /> contact validation', () => {
  beforeEach(() => {
    localStorage.clear();
    listAllProfileOptions.mockClear();
  });

  test('creates a client without requiring a contact', async () => {
    const props = renderClientsView();
    const user = await openAddClientModal();
    await fillRequiredClientFields(user);

    await submitClientForm(user);

    await waitFor(() => expect(props.onAddClient).toHaveBeenCalledTimes(1));
    // On create, empty optional fields must be omitted (sent as `undefined`,
    // stripped by normalizeClientPayload). `clientCreateBodySchema` only
    // accepts strings, so sending `null` would 400 the request — see
    // the edit-path test below for why update uses `null` instead.
    expect(props.onAddClient).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Acme Srl',
        clientCode: 'ACME',
        fiscalCode: 'IT12345678901',
        contacts: [],
        contactName: undefined,
        email: undefined,
        phone: undefined,
      }),
    );
    const createPayload = (props.onAddClient as ReturnType<typeof mock>).mock.calls[0][0] as Record<
      string,
      unknown
    >;
    for (const field of ['contactName', 'email', 'phone', 'description', 'atecoCode', 'website']) {
      expect(createPayload[field]).not.toBeNull();
    }
    expect(screen.queryByText('common:validation.required')).not.toBeInTheDocument();
  });

  test.each(['CAP', 'x1', 'MIXED'])(
    'preserves a streetless address and unchanged legacy code %s',
    async (clientCode) => {
      const client = {
        id: 'c',
        name: 'Roma',
        clientCode,
        fiscalCode: 'IT1',
        address: clientCode === 'MIXED' ? 'Via Esempio, Roma' : '00100 Roma, Italia',
        addressState: 'Roma',
        addressCap: '00100',
        addressCountry: 'Italia',
      };
      const props = renderClientsView({
        clients: [client, { id: 'd', name: 'Other', clientCode: 'X1' }],
      });
      const user = userEvent.setup();
      await user.click(await screen.findByText('Roma'));
      expect(screen.getByPlaceholderText('crm:clients.addressPlaceholder')).toHaveValue(
        clientCode === 'MIXED' ? 'Via Esempio' : '',
      );
      await user.type(await screen.findByPlaceholderText('crm:clients.description'), 'Note');
      await submitClientForm(user);
      expect(props.onUpdateClient).toHaveBeenCalledWith(
        'c',
        expect.objectContaining({ description: 'Note' }),
      );
      const payload = (props.onUpdateClient as ReturnType<typeof mock>).mock.calls[0][1];
      expect(Object.keys(payload).filter((k) => k.startsWith('address'))).toEqual([]);
    },
  );

  test.each([
    ['Via Roma 10', '', 'Via Roma 10'],
    ['Via Roma 10, Italia', '10', 'Via Roma'],
    ['10, Italia', '10', ''],
  ])(
    'keeps legacy street content when changing the country in %s',
    async (address, addressCivicNumber, street) => {
      const props = renderClientsView({
        clients: [
          {
            id: 'c',
            name: 'Legacy',
            clientCode: 'Old',
            fiscalCode: 'IT1',
            address,
            addressCivicNumber,
            addressCountry: 'Italia',
          },
        ],
      });
      const user = userEvent.setup();
      await user.click(await screen.findByText('Legacy'));
      expect(screen.getByPlaceholderText('crm:clients.addressPlaceholder')).toHaveValue(street);
      fireEvent.change(screen.getByPlaceholderText('crm:clients.countryPlaceholder'), {
        target: { value: 'Francia' },
      });
      await submitClientForm(user);
      expect(props.onUpdateClient).toHaveBeenCalledWith(
        'c',
        expect.objectContaining({
          addressCountry: 'Francia',
          expected: { addressCountry: 'Italia' },
        }),
      );
    },
  );

  test('keeps a legacy street and composes an explicitly changed locality once', async () => {
    const props = renderClientsView({
      clients: [
        { id: 'c', name: 'Legacy', clientCode: 'Old', fiscalCode: 'IT1', address: 'Via Roma' },
      ],
    });
    const user = userEvent.setup();
    await user.click(await screen.findByText('Legacy'));
    expect(screen.getByPlaceholderText('crm:clients.addressPlaceholder')).toHaveValue('Via Roma');
    await user.type(screen.getByPlaceholderText('crm:clients.statePlaceholder'), 'Milano');
    await submitClientForm(user);
    expect(props.onUpdateClient).toHaveBeenCalledWith(
      'c',
      expect.objectContaining({
        addressState: 'Milano',
        expected: { addressState: null },
      }),
    );
  });

  test('focuses and describes the first invalid field in a named dialog', async () => {
    renderClientsView();
    const user = await openAddClientModal();
    await submitClientForm(user);
    const code = screen.getByPlaceholderText('crm:clients.clientCodePlaceholder');
    expect(document.activeElement === code).toBe(true);
    expect(code).toHaveAccessibleDescription('common:validation.required');
    expect(screen.getByRole('dialog')).toHaveAccessibleName('crm:clients.addClient');
    expect(screen.getByPlaceholderText('crm:clients.namePlaceholder')).toHaveAttribute(
      'maxlength',
      '255',
    );
    expect(screen.getByPlaceholderText('crm:clients.capPlaceholder')).toHaveAttribute(
      'maxlength',
      '20',
    );
  });

  const savedClient = {
    id: 'c',
    name: 'Synthetic',
    clientCode: 'TEST',
    fiscalCode: 'IT1',
    website: 'https://old.example',
    description: 'Old text',
    atecoCode: '42.10',
    addressLine: 'Via Test',
    addressCivicNumber: '12',
    address: 'Via Test 12',
  };

  test('submits only changed description from an older client form', async () => {
    const props = renderClientsView({ clients: [savedClient] });
    const user = userEvent.setup();
    await user.click(await screen.findByText(savedClient.name));
    await user.type(await screen.findByDisplayValue('Old text'), ' updated');
    await submitClientForm(user);
    expect(props.onUpdateClient).toHaveBeenCalledWith('c', {
      description: 'Old text updated',
      expected: { description: 'Old text' },
    });
  });

  test('submits explicit clears for optional text and civic number', async () => {
    const props = renderClientsView({ clients: [savedClient] });
    const user = userEvent.setup();
    await user.click(await screen.findByText(savedClient.name));
    for (const value of ['Old text', savedClient.website, '42.10', '12'])
      await user.clear(await screen.findByDisplayValue(value));
    await submitClientForm(user);
    expect(props.onUpdateClient).toHaveBeenCalledWith('c', {
      description: null,
      website: null,
      atecoCode: null,
      addressCivicNumber: '',
      expected: {
        description: 'Old text',
        website: savedClient.website,
        atecoCode: '42.10',
        addressCivicNumber: '12',
      },
    });
  });

  test('keeps unsaved changes visible on conflict and skips an unchanged save', async () => {
    const props = renderClientsView({ clients: [savedClient] });
    const user = userEvent.setup();
    await user.click(await screen.findByText(savedClient.name));
    await submitClientForm(user);
    expect(props.onUpdateClient).not.toHaveBeenCalled();
    await user.click(await screen.findByText(savedClient.name));
    (props.onUpdateClient as ReturnType<typeof mock>).mockRejectedValueOnce(
      Object.assign(new Error('Client changed'), {
        status: 409,
        errorCode: 'client_fields_changed',
      }),
    );
    await user.type(await screen.findByDisplayValue('Old text'), ' draft');
    await submitClientForm(user);
    expect(await screen.findByText('crm:clients.editConflict')).toBeVisible();
    expect(screen.getByDisplayValue('Old text draft')).toBeVisible();
  });

  test('ignores a second submit while the first edit is pending', async () => {
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const onUpdateClient = mock(() => pending);
    renderClientsView({ clients: [savedClient], onUpdateClient });
    const user = userEvent.setup();
    await user.click(await screen.findByText(savedClient.name));
    await user.type(await screen.findByDisplayValue('Old text'), ' edit');
    await submitClientForm(user);
    await submitClientForm(user);
    expect(onUpdateClient).toHaveBeenCalledTimes(1);
    await act(async () => {
      finish();
      await pending;
    });
  });

  test('locks creation through a pending save and preserves the draft on failure', async () => {
    const pending = Promise.withResolvers<void>();
    const onAddClient = mock(() => pending.promise);
    renderClientsView({ onAddClient });
    const user = await openAddClientModal();
    await fillRequiredClientFields(user);
    await submitClientForm(user);
    await submitClientForm(user);
    expect(onAddClient).toHaveBeenCalledTimes(1);
    expect(screen.getByDisplayValue('Acme Srl').closest('form')).toHaveAttribute('inert');
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeVisible();
    await act(async () => pending.reject(new Error('Fiscal code already exists')));
    expect(screen.getByDisplayValue('IT12345678901')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByDisplayValue('Acme Srl').closest('form')).not.toHaveAttribute('inert');
    onAddClient.mockResolvedValueOnce(undefined);
    await submitClientForm(user);
    expect(onAddClient).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('protects the contact draft until saved or cancelled', async () => {
    const props = renderClientsView({ clients: [savedClient] });
    const user = userEvent.setup();
    await user.click(await screen.findByText(savedClient.name));
    const add = screen.getByRole('button', { name: 'crm:clients.addContact' });
    await user.click(add);
    const name = screen.getByPlaceholderText('crm:clients.fullNamePlaceholder');
    fireEvent.change(name, { target: { value: 'First' } });
    await user.click(add);
    expect(name).toHaveValue('First');
    await user.click(screen.getByRole('button', { name: 'common:buttons.save' }));
    await user.click(add);
    fireEvent.change(screen.getByPlaceholderText('crm:clients.fullNamePlaceholder'), {
      target: { value: 'Second' },
    });
    await submitClientForm(user);
    expect(props.onUpdateClient).toHaveBeenCalledWith(
      savedClient.id,
      expect.objectContaining({
        contacts: [
          expect.objectContaining({ fullName: 'First' }),
          expect.objectContaining({ fullName: 'Second' }),
        ],
      }),
    );
  });

  test('validates changed codes but omits an unchanged historic code', async () => {
    const props = renderClientsView({ clients: [{ ...savedClient, clientCode: 'OLD/04' }] });
    const user = userEvent.setup();
    await user.click(await screen.findByText(savedClient.name));
    const code = await screen.findByDisplayValue('OLD/04');
    fireEvent.change(code, { target: { value: 'BAD/04' } });
    await submitClientForm(user);
    expect(code).toHaveAttribute('aria-invalid', 'true');
    fireEvent.change(code, { target: { value: 'OLD/04' } });
    fireEvent.change(screen.getByDisplayValue('Old text'), { target: { value: 'New text' } });
    await submitClientForm(user);
    expect(props.onUpdateClient).toHaveBeenCalledWith(savedClient.id, {
      description: 'New text',
      expected: { description: 'Old text' },
    });
  });

  const openSectorOptions = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(await screen.findByText(savedClient.name));
    await user.click(screen.getAllByRole('button', { name: 'common:buttons.manage' })[0]);
    return screen.findByPlaceholderText('crm:clients.valuePlaceholder');
  };

  test('locks profile option edits and repeated Enter during save', async () => {
    const pending = Promise.withResolvers<ClientProfileOption>();
    const create = mock(() => pending.promise);
    renderClientsView({ clients: [savedClient], onCreateClientProfileOption: create });
    const user = userEvent.setup();
    const input = await openSectorOptions(user);
    fireEvent.change(input, { target: { value: profileOption.value } });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(create).toHaveBeenCalledTimes(1);
    expect(input).toHaveAttribute('readonly');
    await user.keyboard('{Escape}');
    expect(input).toBeVisible();
    await act(async () => pending.resolve(profileOption));
    expect(input).toHaveValue('');
    expect(input).not.toHaveAttribute('readonly');
  });

  const profileActions = (value: string) =>
    within(screen.getByRole('cell', { name: value }).closest('tr') as HTMLElement).getByRole(
      'button',
      { name: 'table.rowActions' },
    );

  test('opens profile actions from the row menu and blocks deletion of used options', async () => {
    const used = { ...profileOption, id: 'used', value: 'Retail', usageCount: 1 };
    listAllProfileOptions.mockResolvedValueOnce({
      ...emptyProfileOptions,
      sector: [used, profileOption],
    });
    const props = renderClientsView({ clients: [savedClient] });
    const user = userEvent.setup();
    const input = await openSectorOptions(user);
    expect(screen.queryByRole('button', { name: 'common:buttons.edit' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'common:buttons.delete' })).toBeNull();
    await user.click(profileActions(used.value));
    const blocked = await screen.findByRole('menuitem', { name: 'common:buttons.delete' });
    expect(blocked).toBeDisabled();
    expect(blocked).toHaveTextContent('crm:clients.deleteProfileOptionBlocked');
    await user.click(screen.getByRole('menuitem', { name: 'common:buttons.edit' }));
    expect(input).toHaveValue(used.value);
    await user.click(
      within(input.closest('[role=dialog]') as HTMLElement).getByRole('button', {
        name: 'common:buttons.cancel',
      }),
    );
    await user.click(profileActions(profileOption.value));
    await user.click(await screen.findByRole('menuitem', { name: 'common:buttons.delete' }));
    expect(props.onDeleteClientProfileOption).toHaveBeenCalledWith('sector', profileOption.id);
  });

  test('renaming the selected profile option leaves only the independent edit to save', async () => {
    const updated = { ...profileOption, value: 'Industry' };
    listAllProfileOptions
      .mockResolvedValueOnce({ ...emptyProfileOptions, sector: [profileOption] })
      .mockResolvedValueOnce({ ...emptyProfileOptions, sector: [updated] });
    const props = renderClientsView({
      clients: [{ ...savedClient, sector: profileOption.value }],
      onUpdateClientProfileOption: mock(async () => updated),
    });
    const user = userEvent.setup();
    const input = await openSectorOptions(user);
    const dialog = within(input.closest('[role=dialog]') as HTMLElement);
    await user.click(profileActions(profileOption.value));
    await user.click(await screen.findByRole('menuitem', { name: 'common:buttons.edit' }));
    fireEvent.change(input, { target: { value: updated.value } });
    await user.click(dialog.getByRole('button', { name: 'common:buttons.update' }));
    await dialog.findByRole('cell', { name: updated.value });
    await user.click(dialog.getByRole('button', { name: 'Close' }));
    fireEvent.change(screen.getByDisplayValue('Old text'), { target: { value: 'New text' } });
    await submitClientForm(user);
    expect(props.onUpdateClient).toHaveBeenCalledWith(savedClient.id, {
      description: 'New text',
      expected: { description: 'Old text' },
    });
  });

  const contactCases: Partial<Client>[] = [
    { email: 'office@example.test', phone: '+39 06 1234' },
    { email: 'office@example.test' },
    { phone: '+39 06 1234' },
    { contactName: 'Ada Rossi', email: 'ada@example.test' },
    { contacts: [{ fullName: 'Ada Rossi' }, { fullName: 'Luca Bianchi' }] },
  ];

  test.each(contactCases)(
    'leaves contact fields untouched on a description edit with %j',
    async (details) => {
      const client: Client = {
        id: 'client-1',
        name: 'Acme Srl',
        clientCode: 'ACME',
        fiscalCode: 'IT12345678901',
        contacts: [],
        ...details,
      };
      const props = renderClientsView({ clients: [client] });
      const user = userEvent.setup();
      await user.click(await screen.findByText(client.name));
      await user.type(await screen.findByPlaceholderText('crm:clients.description'), 'Updated');
      await submitClientForm(user);

      await waitFor(() => expect(props.onUpdateClient).toHaveBeenCalledTimes(1));
      const payload = (props.onUpdateClient as ReturnType<typeof mock>).mock.calls[0][1];
      expect(payload).toMatchObject({ description: 'Updated' });
      for (const field of ['contacts', 'contactName', 'email', 'phone']) {
        expect(payload).not.toHaveProperty(field);
      }
    },
  );

  const openPrimaryContactActions = async () => {
    const client: Client = {
      id: 'client-1',
      name: 'Acme Srl',
      clientCode: 'ACME',
      fiscalCode: 'IT12345678901',
      contacts: [{ fullName: 'Ada Rossi', email: 'ada@example.test', phone: '+39 06 1234' }],
    };
    const props = renderClientsView({ clients: [client] });
    const user = userEvent.setup();
    await user.click(await screen.findByText(client.name));
    await user.click(await screen.findByRole('button', { name: /crm:clients.contactsList/ }));
    const contactRow = (await screen.findByText('Ada Rossi')).closest('tr');
    if (!contactRow) throw new Error('contact row not found');
    await user.click(within(contactRow).getByRole('button', { name: 'table.rowActions' }));
    return { props, user };
  };

  test('clearing only the primary email keeps the phone and contact on submit', async () => {
    const { props, user } = await openPrimaryContactActions();
    await user.click(await screen.findByRole('menuitem', { name: 'common:buttons.edit' }));
    await user.clear(await screen.findByDisplayValue('ada@example.test'));
    await submitClientForm(user);
    await waitFor(() =>
      expect(props.onUpdateClient).toHaveBeenCalledWith(
        'client-1',
        expect.objectContaining({
          contacts: [{ fullName: 'Ada Rossi', role: '', email: '', phone: '+39 06 1234' }],
          contactName: 'Ada Rossi',
          email: null,
          phone: '+39 06 1234',
        }),
      ),
    );
  });

  test('regression #405: removing the last contact clears all primary fields', async () => {
    const { props, user } = await openPrimaryContactActions();
    await user.click(await screen.findByRole('menuitem', { name: 'common:buttons.delete' }));
    await submitClientForm(user);

    await waitFor(() => expect(props.onUpdateClient).toHaveBeenCalledTimes(1));
    expect(props.onUpdateClient).toHaveBeenCalledWith(
      'client-1',
      expect.objectContaining({
        contacts: [],
        contactName: null,
        email: null,
        phone: null,
      }),
    );
  });

  test('requires a contact name when submitting a partially filled contact draft', async () => {
    const props = renderClientsView();
    const user = await openAddClientModal();
    await fillRequiredClientFields(user);

    await user.click(screen.getByRole('button', { name: 'crm:clients.addContact' }));
    await user.type(screen.getByPlaceholderText('crm:clients.rolePlaceholder'), 'Buyer');
    await submitClientForm(user);

    expect(props.onAddClient).not.toHaveBeenCalled();
    expect(screen.getByText('common:validation.required')).toBeInTheDocument();
  });

  test('requires a contact name when saving a contact draft', async () => {
    const props = renderClientsView();
    const user = await openAddClientModal();

    await user.click(screen.getByRole('button', { name: 'crm:clients.addContact' }));
    await user.click(screen.getAllByRole('button', { name: 'common:buttons.save' })[0]);

    expect(props.onAddClient).not.toHaveBeenCalled();
    expect(screen.getByText('common:validation.required')).toBeInTheDocument();
  });
});

describe('<ClientsView /> dark-mode form inputs', () => {
  beforeEach(() => {
    localStorage.clear();
    listAllProfileOptions.mockClear();
  });

  test('form fields render the theme-aware shadcn Input, not a hardcoded light fill', async () => {
    renderClientsView();
    await openAddClientModal();

    const codeInput = screen.getByPlaceholderText('crm:clients.clientCodePlaceholder');
    // Migrated to the shadcn Input primitive so the theme-aware base (and aria-invalid
    // destructive state) applies instead of the old bg-zinc-50 / bg-red-50 light slab.
    expect(codeInput).toHaveAttribute('data-slot', 'input');
    expect(codeInput.className).not.toContain('bg-zinc-50');
    expect(codeInput.className).not.toContain('bg-red-50');
    expect(codeInput.className).not.toContain('border-zinc-200');
  });
});

describe('<ClientsView /> dark-mode error banners (issue #768 follow-up)', () => {
  test('the contact + general validation banners avoid light-only red classes', async () => {
    const source = await readComponentSource('CRM/ClientsView.tsx');
    // Error banners use translucent red plus an explicit dark-mode text color so they read
    // correctly on the dark dialog surface, matching the amber warning banners from #768.
    expectSourceContainsAll(source, ['border-red-500/30', 'bg-red-500/10', 'dark:text-red-300']);
    // The old light-only banner border (a pale red slab in dark mode) is gone. Input invalid
    // states use border-red-500, so border-red-200 is unique to the message banners here.
    expectSourceOmitsAll(source, ['border-red-200']);
  });
});

describe('<ClientsView /> dark-mode form chrome', () => {
  test('field labels and table containers use theme tokens', async () => {
    const source = await readComponentSource('CRM/ClientsView.tsx');
    // The contact-draft panel uses muted foreground labels against a theme-aware background.
    expectSourceContainsAll(source, [
      'text-xs font-bold text-muted-foreground',
      'containerClassName="shadow-none border-border rounded-2xl"',
      'p-4 bg-muted/50 rounded-xl border border-border',
    ]);
    expectSourceOmitsAll(source, [
      'text-xs font-bold text-zinc-500',
      'shadow-none border-zinc-200 rounded-2xl',
      'p-4 bg-zinc-50 rounded-xl border border-zinc-200',
    ]);
  });
});
