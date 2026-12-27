import { describe, expect, mock, test } from 'bun:test';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Workbook, type Worksheet } from 'exceljs';
import type { ComponentProps } from 'react';
import type { BulkSupplierCreateInput, Supplier } from '../../../types';
import {
  buildImportWorkbook,
  IMPORT_FIRST_DATA_ROW,
  IMPORT_WORKSHEET_NAME,
} from '../../../utils/entityImportWorkbook';
import {
  buildSupplierImportDefinition,
  SUPPLIER_IMPORT_FIELDS,
} from '../../../utils/supplierImportWorkbook';
import { installI18nMock } from '../../helpers/i18n';
import { render } from '../../helpers/render';
import { expectSourceContainsAll, readComponentSource } from '../modalStylingTestUtils';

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

const SuppliersView = (await import('../../../components/CRM/SuppliersView')).default;

const supplier: Supplier = {
  id: 'supplier-1',
  name: 'CloudSeat Licensing',
  supplierCode: 'DM-SUP-002',
  contacts: [
    {
      fullName: 'Andrea Monti',
      role: 'Buyer',
      email: 'channel@cloudseat.dev',
      phone: '+39 06 7700 2002',
    },
    { fullName: 'Laura Bianchi', role: 'Support', email: 'support@cloudseat.dev' },
  ],
  contactName: 'Andrea Monti',
  email: 'channel@cloudseat.dev',
  phone: '+39 06 7700 2002',
  vatNumber: 'IT20000000002',
  taxCode: 'CLSLDR80A02H501Z',
  createdAt: Date.UTC(2025, 11, 19),
};

const supplierProps = (overrides: Partial<ComponentProps<typeof SuppliersView>> = {}) => {
  const props: ComponentProps<typeof SuppliersView> = {
    suppliers: [supplier],
    loadSentTotals: async () => [],
    currency: 'EUR',
    onAddSupplier: mock(async () => supplier),
    onAddSuppliersBulk: mock(async (suppliers: BulkSupplierCreateInput[]) => ({
      summary: { total: suppliers.length, succeeded: suppliers.length, failed: 0 },
      results: suppliers.map((_, index) => ({ index, success: true as const, supplier })),
    })),
    onUpdateSupplier: mock(async () => supplier),
    onDeleteSupplier: mock(async () => {}),
    permissions: ['crm.suppliers.view'],
    ...overrides,
  };

  return props;
};
const renderSuppliersView = (overrides: Partial<ComponentProps<typeof SuppliersView>> = {}) => {
  const props = supplierProps(overrides);
  render(<SuppliersView {...props} />);
  return props;
};

const expectSupplierValueCell = (cell: HTMLElement, value: string) => {
  expect(cell).toHaveTextContent(value);
  const valueElement = within(cell).getByText(value);
  expect(valueElement.className).toContain('text-xs text-zinc-600');
};

const requireWorksheet = (workbook: Workbook, name: string): Worksheet => {
  const worksheet = workbook.getWorksheet(name);
  if (!worksheet) throw new Error(`Missing worksheet ${name}`);
  return worksheet;
};

const makeSupplierWorkbookFile = async (
  rows: Array<Partial<Record<(typeof SUPPLIER_IMPORT_FIELDS)[number], string>>>,
) => {
  const workbook = await buildImportWorkbook(
    new Workbook(),
    buildSupplierImportDefinition((key) => key),
  );
  const worksheet = requireWorksheet(workbook, IMPORT_WORKSHEET_NAME);
  rows.forEach((row, rowIndex) => {
    for (const [field, value] of Object.entries(row)) {
      const column = SUPPLIER_IMPORT_FIELDS.indexOf(
        field as (typeof SUPPLIER_IMPORT_FIELDS)[number],
      );
      if (column >= 0)
        worksheet.getCell(IMPORT_FIRST_DATA_ROW + rowIndex, column + 1).value = value;
    }
  });
  const buffer = await workbook.xlsx.writeBuffer();
  return new File([buffer as unknown as BlobPart], 'praetor-suppliers-import.xlsx', {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
};

describe('SuppliersView CRUD failure surfacing', () => {
  test('handleSubmit/handleDelete/handleStatusUpdate await + try/catch + toast', async () => {
    const source = await readComponentSource('CRM/SuppliersView.tsx');

    expectSourceContainsAll(source, [
      "import { toastError } from '../../utils/toast';",
      'const handleSubmit = async (e: React.FormEvent)',
      'await onUpdateSupplier(editingSupplier.id, payload)',
      'await onAddSupplier(payload);',
      'const handleDelete = async () =>',
      'await onDeleteSupplier(supplierToDelete.id);',
      'const handleStatusUpdate = useCallback(',
      'await onUpdateSupplier(id, updates);',
      "t('crm:suppliers.failedToSave')",
      "t('crm:suppliers.failedToDelete')",
      "t('crm:suppliers.failedToUpdateStatus')",
      'void onStatusUpdate(row.id,',
      'isDisabled: !row.isDisabled',
    ]);
  });
});

describe('<SuppliersView /> optional detail columns', () => {
  for (const canViewDetails of [true, false]) {
    test(`requires the full supplier view permission (granted: ${canViewDetails})`, async () => {
      const user = userEvent.setup();
      renderSuppliersView({
        suppliers: [{ ...supplier, address: 'Via Test 1446', paymentTerms: '30 days net' }],
        permissions: [canViewDetails ? 'crm.suppliers_all.view' : 'crm.suppliers.view'],
      });

      expect(screen.queryByRole('columnheader', { name: /crm:suppliers.address/ })).toBeNull();
      await user.click(screen.getByRole('button', { name: 'table.columnSettings' }));
      for (const field of ['pec', 'iban', 'website']) {
        const option = screen.queryByRole('menuitemcheckbox', { name: 'crm:suppliers.' + field });
        if (canViewDetails) expect(option).toHaveAttribute('aria-checked', 'false');
        else expect(option).toBeNull();
      }
      const address = screen.queryByRole('menuitemcheckbox', { name: 'crm:suppliers.address' });

      if (!canViewDetails) {
        expect(address).toBeNull();
        expect(screen.queryByText('Via Test 1446')).toBeNull();
        return;
      }

      expect(address).toHaveAttribute('aria-checked', 'false');
      if (!address) throw new Error('Address option is missing');
      await user.click(address);
      await user.keyboard('{Escape}');
      expect(screen.getByRole('columnheader', { name: /crm:suppliers.address/ })).toBeVisible();
      expect(screen.getByRole('cell', { name: 'Via Test 1446' })).toBeVisible();
      expect(
        screen.queryByRole('button', { name: 'table.filters crm:suppliers.address' }),
      ).toBeNull();
    });
  }
});

describe('<SuppliersView /> bulk creation actions', () => {
  test('shows the split button with create permission', async () => {
    const user = userEvent.setup();
    renderSuppliersView({ permissions: ['crm.suppliers.create', 'crm.suppliers.import'] });

    expect(screen.getByRole('button', { name: 'crm:suppliers.addSupplier' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'crm:suppliers.bulk.addOptions' }));
    expect(
      screen.getByRole('menuitem', { name: 'crm:suppliers.bulk.addMultiple' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('menuitem', { name: 'crm:suppliers.bulk.importExcel' }),
    ).toBeInTheDocument();
  });

  test('does not grant global row updates from base supplier permissions', async () => {
    const props = renderSuppliersView({
      permissions: ['crm.suppliers.view', 'crm.suppliers.update', 'crm.suppliers.delete'],
    });

    await waitFor(() =>
      expect(screen.getByText('CloudSeat Licensing').closest('tr')).not.toHaveClass(
        'cursor-pointer',
      ),
    );
    expect(screen.queryByText('crm:suppliers.editSupplier')).not.toBeInTheDocument();
    expect(props.onUpdateSupplier).not.toHaveBeenCalled();
    expect(props.onDeleteSupplier).not.toHaveBeenCalled();
  });

  test('hides the split button without create permission', () => {
    renderSuppliersView({ permissions: ['crm.suppliers.view'] });
    expect(
      screen.queryByRole('button', { name: 'crm:suppliers.bulk.addOptions' }),
    ).not.toBeInTheDocument();
  });

  test('keeps only failed supplier rows and retries them', async () => {
    const createBulk = mock()
      .mockResolvedValueOnce({
        summary: { total: 2, succeeded: 1, failed: 1 },
        results: [
          { index: 0, success: true, supplier },
          {
            index: 1,
            success: false,
            errors: [{ field: 'name', code: 'required', message: 'Required' }],
          },
        ],
      })
      .mockResolvedValueOnce({
        summary: { total: 1, succeeded: 1, failed: 0 },
        results: [{ index: 0, success: true, supplier }],
      });
    const user = userEvent.setup();
    renderSuppliersView({
      suppliers: [],
      permissions: ['crm.suppliers.create', 'crm.suppliers.import'],
      onAddSuppliersBulk: createBulk,
    });
    await user.click(screen.getByRole('button', { name: 'crm:suppliers.bulk.addOptions' }));
    await user.click(screen.getByRole('menuitem', { name: 'crm:suppliers.bulk.addMultiple' }));
    const dialog = await screen.findByRole('dialog', { name: 'crm:suppliers.bulk.title' });
    await user.click(within(dialog).getByRole('button', { name: 'crm:suppliers.bulk.addRow' }));

    const codes = within(dialog).getAllByPlaceholderText('crm:suppliers.codePlaceholder');
    const names = within(dialog).getAllByPlaceholderText('crm:suppliers.namePlaceholder');
    const vatNumbers = within(dialog).getAllByPlaceholderText('crm:suppliers.vatPlaceholder');
    fireEvent.change(codes[0], { target: { value: 'SUP-1' } });
    fireEvent.change(names[0], { target: { value: 'First' } });
    fireEvent.change(vatNumbers[0], { target: { value: 'IT1' } });
    fireEvent.change(codes[1], { target: { value: 'SUP-2' } });
    fireEvent.change(vatNumbers[1], { target: { value: 'IT2' } });
    await user.click(
      within(dialog).getByRole('button', { name: 'crm:suppliers.bulk.createSuppliers' }),
    );

    await waitFor(() => expect(createBulk).toHaveBeenCalledTimes(1));
    expect(within(dialog).getAllByPlaceholderText('crm:suppliers.codePlaceholder')).toHaveLength(1);
    expect(within(dialog).getByText('common:validation.required')).toBeInTheDocument();
    fireEvent.change(within(dialog).getByPlaceholderText('crm:suppliers.namePlaceholder'), {
      target: { value: 'Second' },
    });
    await user.click(
      within(dialog).getByRole('button', { name: 'crm:suppliers.bulk.createSuppliers' }),
    );

    await waitFor(() => expect(createBulk).toHaveBeenCalledTimes(2));
    expect(createBulk.mock.calls[1]?.[0]).toEqual([
      { supplierCode: 'SUP-2', name: 'Second', vatNumber: 'IT2' },
    ]);
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'crm:suppliers.bulk.title' }),
      ).not.toBeInTheDocument(),
    );
  });

  test('imports the strict supplier workbook and retries only failed records', async () => {
    window.ExcelJS = { Workbook };
    const createBulk = mock()
      .mockResolvedValueOnce({
        summary: { total: 2, succeeded: 1, failed: 1 },
        results: [
          { index: 0, success: true, supplier },
          {
            index: 1,
            success: false,
            errors: [{ field: 'vatNumber', code: 'duplicate', message: 'Duplicate' }],
          },
        ],
      })
      .mockResolvedValueOnce({
        summary: { total: 1, succeeded: 1, failed: 0 },
        results: [{ index: 0, success: true, supplier }],
      });
    const user = userEvent.setup();
    renderSuppliersView({
      suppliers: [],
      permissions: ['crm.suppliers.create', 'crm.suppliers.import'],
      onAddSuppliersBulk: createBulk,
    });
    await user.click(screen.getByRole('button', { name: 'crm:suppliers.bulk.addOptions' }));
    await user.click(screen.getByRole('menuitem', { name: 'crm:suppliers.bulk.importExcel' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'crm:suppliers.bulk.excel.title',
    });
    const file = await makeSupplierWorkbookFile([
      {
        supplierCode: 'SUP-XLSX-1',
        name: 'Excel Supplier One',
        vatNumber: 'IT123-1',
        pec: 'legal@example.test',
        iban: 'IT60X0542811101000000123456',
        website: 'https://example.test',
        contactName: 'Jane',
        contactRole: 'Buyer',
        email: 'jane@example.test',
        phone: '+39 123',
      },
      {
        supplierCode: 'SUP-XLSX-2',
        name: 'Excel Supplier Two',
        vatNumber: 'IT123-2',
      },
    ]);

    fireEvent.change(within(dialog).getByLabelText('crm:suppliers.bulk.excel.fileLabel'), {
      target: { files: [file] },
    });
    await within(dialog).findByText('crm:suppliers.bulk.excel.readyTitle', {}, { timeout: 5000 });
    await user.click(
      within(dialog).getByRole('button', { name: 'crm:suppliers.bulk.excel.importButton' }),
    );

    await waitFor(() => expect(createBulk).toHaveBeenCalledTimes(1));
    expect(createBulk).toHaveBeenCalledWith([
      {
        supplierCode: 'SUP-XLSX-1',
        name: 'Excel Supplier One',
        vatNumber: 'IT123-1',
        pec: 'legal@example.test',
        iban: 'IT60X0542811101000000123456',
        website: 'https://example.test',
        contactName: 'Jane',
        contactRole: 'Buyer',
        email: 'jane@example.test',
        phone: '+39 123',
      },
      {
        supplierCode: 'SUP-XLSX-2',
        name: 'Excel Supplier Two',
        vatNumber: 'IT123-2',
      },
    ]);
    expect(within(dialog).getByText('crm:suppliers.bulk.excel.resultTitle')).toBeInTheDocument();
    const importButton = within(dialog).getByRole('button', {
      name: 'crm:suppliers.bulk.excel.importButton',
    });
    expect(importButton).toBeEnabled();

    await user.click(importButton);
    await waitFor(() => expect(createBulk).toHaveBeenCalledTimes(2));
    expect(createBulk.mock.calls[1]?.[0]).toEqual([
      {
        supplierCode: 'SUP-XLSX-2',
        name: 'Excel Supplier Two',
        vatNumber: 'IT123-2',
      },
    ]);
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'crm:suppliers.bulk.excel.title' }),
      ).not.toBeInTheDocument(),
    );
  });
});

describe('<SuppliersView /> table contact columns', () => {
  test('renders supplier contact fields in dedicated customer-style columns', async () => {
    renderSuppliersView();

    await waitFor(() =>
      expect(screen.getByText('crm:suppliers.tableHeaders.contactName')).toBeInTheDocument(),
    );
    expect(screen.queryByText('crm:suppliers.tableHeaders.contact')).not.toBeInTheDocument();
    expect(screen.getByText('crm:suppliers.tableHeaders.email')).toBeInTheDocument();
    expect(screen.getByText('crm:suppliers.tableHeaders.phone')).toBeInTheDocument();

    const row = screen.getByText('CloudSeat Licensing').closest('tr');
    if (!row) throw new Error('supplier row not found');
    const cells = within(row).getAllByRole('cell');

    expectSupplierValueCell(cells[3], 'Andrea Monti');
    expectSupplierValueCell(cells[4], 'channel@cloudseat.dev');
    expectSupplierValueCell(cells[5], '+39 06 7700 2002');
  });
});

describe('<SuppliersView /> supplier-order totals', () => {
  test('loads sent totals directly and keeps unavailable amounts distinct from zero', async () => {
    const pending = Promise.withResolvers<{ supplierId: string; total: number }[]>();
    const loadSentTotals = mock(() => pending.promise);
    renderSuppliersView({
      suppliers: [supplier, { ...supplier, id: 'other', name: 'Other' }],
      permissions: ['crm.suppliers.view', 'accounting.supplier_orders.view'],
      loadSentTotals,
    });
    expect(loadSentTotals).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('0,00 EUR')).not.toBeInTheDocument();
    pending.resolve([{ supplierId: supplier.id, total: 10798.8 }]);
    expect(await screen.findByText('10.798,80 EUR')).toBeInTheDocument();
    expect(screen.getByText('0,00 EUR')).toBeInTheDocument();
  });

  test('clears loaded totals when access changes and cancels pending requests', async () => {
    const pending = Promise.withResolvers<{ supplierId: string; total: number }[]>();
    const loadSentTotals = mock((_signal: AbortSignal) => pending.promise).mockResolvedValueOnce([
      { supplierId: supplier.id, total: 123 },
    ]);
    const props = supplierProps();
    const view = render(
      <SuppliersView
        {...props}
        permissions={['accounting.supplier_orders.view']}
        loadSentTotals={loadSentTotals}
      />,
    );
    await screen.findByText('123,00 EUR');
    view.rerender(<SuppliersView {...props} />);
    expect(screen.queryByText('123,00 EUR')).not.toBeInTheDocument();
    view.rerender(
      <SuppliersView
        {...props}
        permissions={['accounting.supplier_orders.view']}
        loadSentTotals={loadSentTotals}
      />,
    );
    expect(screen.queryByText('123,00 EUR')).not.toBeInTheDocument();
    view.unmount();
    expect(loadSentTotals.mock.calls[1][0].aborted).toBe(true);
  });

  test('does not request financial data with only CRM access', async () => {
    const loadSentTotals = mock(async () => []);
    renderSuppliersView({ loadSentTotals });
    await screen.findByText(supplier.name);
    expect(loadSentTotals).not.toHaveBeenCalled();
    expect(screen.queryByText('0,00 EUR')).not.toBeInTheDocument();
  });
});

describe('<SuppliersView /> pending saves', () => {
  const original = { ...supplier, supplierCode: 'OLD/04', notes: 'old', paymentTerms: '30' };
  const startEdit = async () => {
    const pending = Promise.withResolvers<Supplier>();
    const update = mock(() => pending.promise);
    const props = supplierProps({
      suppliers: [original],
      permissions: ['crm.suppliers_all.view', 'crm.suppliers_all.update'],
      onUpdateSupplier: update,
    });
    const view = render(<SuppliersView {...props} />);
    const user = userEvent.setup();
    await user.click(screen.getByText(original.name));
    const notes = await screen.findByDisplayValue('old');
    fireEvent.change(notes, { target: { value: 'first' } });
    const submit = screen.getByRole('button', { name: 'common:buttons.update' });
    const contactAction = async (name: string, action: 'edit' | 'delete') => {
      const row = (await within(screen.getByRole('dialog')).findByText(name)).closest('tr');
      if (!row) throw new Error('Missing contact row');
      await user.click(within(row).getByRole('button', { name: 'table.rowActions' }));
      await user.click(await screen.findByRole('menuitem', { name: `common:buttons.${action}` }));
    };
    return { pending, update, props, view, user, notes, submit, contactAction };
  };

  test('a double click and repeated form submission send one pending update', async () => {
    const { user, submit, pending, update } = await startEdit();
    await user.dblClick(submit);
    expect(update).toHaveBeenCalledTimes(1);
    const form = submit.closest('form');
    if (!form) throw new Error('Missing supplier form');
    fireEvent.submit(form);
    expect(update).toHaveBeenCalledTimes(1);
    expect(submit).toBeDisabled();
    await act(async () => pending.resolve({ ...original, notes: 'first' }));
    expect(screen.queryByText('crm:suppliers.editSupplier')).toBeNull();
  });

  test('keeps later notes and saves only their delta against the acknowledged value', async () => {
    const { user, submit, pending, update, notes, view, props } = await startEdit();
    fireEvent.change(notes, { target: { value: 'first ' } });
    await user.click(submit);
    expect(update).toHaveBeenCalledWith(original.id, {
      notes: 'first ',
      expected: { notes: 'old' },
    });
    await user.type(notes, 'draft');
    const saved = { ...original, notes: 'first', paymentTerms: '60' };
    view.rerender(<SuppliersView {...props} suppliers={[saved]} />);
    await act(async () => pending.resolve(saved));
    expect(screen.queryByDisplayValue('first draft')).toBeInTheDocument();
    expect(screen.getByDisplayValue('60')).toBeInTheDocument();
    expect(update).toHaveBeenCalledTimes(1);
    const latest = { ...saved, notes: 'first draft' };
    update.mockResolvedValueOnce(latest);
    await user.click(submit);
    expect(update).toHaveBeenLastCalledWith(original.id, {
      notes: latest.notes,
      expected: { notes: 'first' },
    });
    expect(screen.queryByText('crm:suppliers.editSupplier')).toBeNull();
    view.unmount();
    renderSuppliersView({ ...props, suppliers: [latest] });
    await user.click(screen.getByText(original.name));
    expect(await screen.findByDisplayValue('first draft')).toBeInTheDocument();
    expect(screen.getByDisplayValue('OLD/04')).toBeInTheDocument();
  });

  test('keeps the original comparison for an unsent field edited while saving', async () => {
    const { user, submit, pending, update } = await startEdit();
    await user.click(submit);
    fireEvent.change(screen.getByDisplayValue('30'), { target: { value: '90' } });
    await act(async () => pending.resolve({ ...original, notes: 'first', paymentTerms: '60' }));
    update.mockRejectedValueOnce(
      Object.assign(new Error('Conflict'), {
        status: 409,
        errorCode: 'supplier_fields_changed',
      }),
    );
    await user.click(submit);
    expect(update).toHaveBeenLastCalledWith(original.id, {
      paymentTerms: '90',
      expected: { paymentTerms: '30' },
    });
    expect(await screen.findByText('crm:suppliers.staleEdit')).toBeInTheDocument();
    expect(screen.getByDisplayValue('90')).toBeInTheDocument();
    expect(submit).toBeEnabled();
  });

  test('preserves a contact draft and its original primary aliases during a notes save', async () => {
    const { user, submit, pending, update } = await startEdit();
    await user.click(submit);
    await user.click(screen.getByRole('button', { name: 'crm:suppliers.addContact' }));
    const name = await screen.findByPlaceholderText('crm:suppliers.fullNamePlaceholder');
    fireEvent.change(name, { target: { value: 'New contact' } });
    await act(async () =>
      pending.resolve({
        ...original,
        notes: 'first',
        contacts: [{ fullName: 'Other' }],
        contactName: 'Other',
      }),
    );
    expect(name).toHaveValue('New contact');
    await user.click(submit);
    expect(update).toHaveBeenLastCalledWith(
      original.id,
      expect.objectContaining({
        contacts: expect.arrayContaining([expect.objectContaining({ fullName: 'New contact' })]),
        expected: {
          contacts: original.contacts,
          contactName: original.contactName,
          email: original.email,
          phone: original.phone,
        },
      }),
    );
  });

  for (const [edited, removed] of [
    ['Andrea Monti', 'Laura Bianchi'],
    ['Laura Bianchi', 'Andrea Monti'],
  ]) {
    test(`keeps the draft for ${edited} when removing ${removed} during a save`, async () => {
      const { user, submit, pending, update, contactAction } = await startEdit();
      await contactAction(edited, 'edit');
      const name = await screen.findByDisplayValue(edited);
      fireEvent.change(name, { target: { value: 'Submitted' } });
      await user.click(submit);
      fireEvent.change(name, { target: { value: 'Later draft' } });
      await contactAction(removed, 'delete');
      const contacts = original.contacts?.map((contact) =>
        contact.fullName === edited ? { ...contact, fullName: 'Submitted' } : contact,
      );
      await act(async () =>
        pending.resolve({
          ...original,
          contacts,
          contactName: contacts?.[0].fullName,
          notes: 'first',
        }),
      );
      expect(screen.getByDisplayValue('Later draft')).toBeInTheDocument();
      await user.click(submit);
      expect(update).toHaveBeenLastCalledWith(
        original.id,
        expect.objectContaining({
          contacts: [expect.objectContaining({ fullName: 'Later draft' })],
          contactName: 'Later draft',
          expected: expect.objectContaining({ contacts }),
        }),
      );
    });
  }

  test('keeps the submitted primary contact when editing another during the save', async () => {
    const { user, submit, pending, update, contactAction } = await startEdit();
    const editContact = async (name: string, replacement: string) => {
      await contactAction(name, 'edit');
      fireEvent.change(await screen.findByDisplayValue(name), { target: { value: replacement } });
    };
    await editContact('Andrea Monti', 'Primary updated');
    await user.click(submit);
    await editContact('Laura Bianchi', 'Second updated');
    const contacts = original.contacts?.map((contact, i) =>
      i === 0 ? { ...contact, fullName: 'Primary updated' } : contact,
    );
    await act(async () =>
      pending.resolve({ ...original, contacts, contactName: 'Primary updated', notes: 'first' }),
    );
    await user.click(submit);
    expect(update).toHaveBeenLastCalledWith(
      original.id,
      expect.objectContaining({
        contacts: [
          expect.objectContaining({ fullName: 'Primary updated' }),
          expect.objectContaining({ fullName: 'Second updated' }),
        ],
        contactName: 'Primary updated',
        expected: expect.objectContaining({ contacts, contactName: 'Primary updated' }),
      }),
    );
  });

  test('continues editing a new contact in place after submitting the supplier', async () => {
    const { user, submit, pending, update } = await startEdit();
    await user.click(screen.getByRole('button', { name: 'crm:suppliers.addContact' }));
    const name = await screen.findByPlaceholderText('crm:suppliers.fullNamePlaceholder');
    fireEvent.change(name, { target: { value: 'New' } });
    await user.click(submit);
    await user.type(name, ' contact');
    const contacts = [...(original.contacts ?? []), { fullName: 'New' }];
    await act(async () => pending.resolve({ ...original, contacts, notes: 'first' }));
    await user.click(submit);
    expect(update).toHaveBeenLastCalledWith(
      original.id,
      expect.objectContaining({
        contacts: [
          expect.objectContaining({ fullName: 'Andrea Monti' }),
          expect.objectContaining({ fullName: 'Laura Bianchi' }),
          expect.objectContaining({ fullName: 'New contact' }),
        ],
        expected: expect.objectContaining({ contacts }),
      }),
    );
  });

  test('a failed save still lets the user discard the submitted contact draft', async () => {
    const { user, submit, pending, update } = await startEdit();
    await user.click(screen.getByRole('button', { name: 'crm:suppliers.addContact' }));
    const name = await screen.findByPlaceholderText('crm:suppliers.fullNamePlaceholder');
    fireEvent.change(name, { target: { value: 'Discard me' } });
    await user.click(submit);
    await act(async () => pending.reject(new Error('Save failed')));
    const panel = name.closest<HTMLElement>('.grid');
    if (!panel) throw new Error('Missing draft panel');
    await user.click(within(panel).getByRole('button', { name: 'common:buttons.cancel' }));
    update.mockResolvedValueOnce({ ...original, notes: 'first' });
    await user.click(submit);
    expect(update).toHaveBeenLastCalledWith(original.id, {
      notes: 'first',
      expected: { notes: 'old' },
    });
  });

  test('keeps a later note on a failed save and releases the pending guard', async () => {
    const { user, submit, pending, update, notes } = await startEdit();
    await user.click(submit);
    fireEvent.change(notes, { target: { value: 'later' } });
    await act(async () => pending.reject(new Error('Save failed')));
    expect(await screen.findByText('Save failed')).toBeInTheDocument();
    expect(notes).toHaveValue('later');
    update.mockResolvedValueOnce({ ...original, notes: 'later' });
    await user.click(submit);
    expect(update).toHaveBeenLastCalledWith(original.id, {
      notes: 'later',
      expected: { notes: 'old' },
    });
    expect(screen.queryByText('crm:suppliers.editSupplier')).toBeNull();
  });

  test('saving later notes on a new record updates the created supplier only once', async () => {
    const pending = Promise.withResolvers<Supplier>();
    const create = mock(() => pending.promise);
    const props = renderSuppliersView({
      suppliers: [],
      permissions: ['crm.suppliers.create', 'crm.suppliers_all.view', 'crm.suppliers_all.update'],
      onAddSupplier: create,
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'crm:suppliers.addSupplier' }));
    for (const [field, value] of Object.entries({
      code: supplier.supplierCode,
      name: supplier.name,
      vat: supplier.vatNumber,
    })) {
      fireEvent.change(screen.getByPlaceholderText(`crm:suppliers.${field}Placeholder`), {
        target: { value },
      });
    }
    await user.dblClick(screen.getByRole('button', { name: 'common:buttons.save' }));
    fireEvent.change(screen.getByPlaceholderText('crm:suppliers.notesPlaceholder'), {
      target: { value: 'later' },
    });
    await act(async () => pending.resolve({ ...supplier, contacts: [], contactName: undefined }));
    await user.click(screen.getByRole('button', { name: 'common:buttons.update' }));
    expect(create).toHaveBeenCalledTimes(1);
    expect(props.onUpdateSupplier).toHaveBeenCalledWith(supplier.id, {
      notes: 'later',
      expected: { notes: null },
    });
  });

  test('an obsolete failure cannot unlock or show errors in a newer save', async () => {
    const { user, submit, pending, update } = await startEdit();
    await user.click(submit);
    await user.click(screen.getByRole('button', { name: 'common:buttons.cancel' }));
    await user.click(screen.getByText(original.name));
    const notes = await screen.findByDisplayValue('old');
    fireEvent.change(notes, { target: { value: 'second' } });
    const second = Promise.withResolvers<Supplier>();
    update.mockReturnValueOnce(second.promise);
    const nextSubmit = screen.getByRole('button', { name: 'common:buttons.update' });
    await user.click(nextSubmit);
    await act(async () => pending.reject(new Error('Obsolete error')));
    expect(screen.queryByText('Obsolete error')).toBeNull();
    expect(nextSubmit).toBeDisabled();
    expect(notes).toHaveValue('second');
    await act(async () => second.resolve({ ...original, notes: 'second' }));
    expect(screen.queryByText('crm:suppliers.editSupplier')).toBeNull();
  });

  test('a completed save cannot close a reopened editor', async () => {
    const { user, submit, pending } = await startEdit();
    await user.click(submit);
    await user.click(screen.getByRole('button', { name: 'common:buttons.cancel' }));
    await user.click(screen.getByText(original.name));
    fireEvent.change(await screen.findByDisplayValue('old'), { target: { value: 'reopened' } });
    await act(async () => pending.resolve({ ...original, notes: 'first' }));
    expect(screen.queryByDisplayValue('reopened')).toBeInTheDocument();
  });
});

describe('<SuppliersView /> multiple contacts', () => {
  test('creates a supplier without requiring contacts or sending legacy aliases', async () => {
    const props = renderSuppliersView({
      suppliers: [],
      permissions: ['crm.suppliers.create', 'crm.suppliers.import'],
    });
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'crm:suppliers.addSupplier' }));
    await user.type(screen.getByPlaceholderText('crm:suppliers.codePlaceholder'), 'SUP-NEW');
    await user.type(screen.getByPlaceholderText('crm:suppliers.namePlaceholder'), 'New Supplier');
    await user.type(screen.getByPlaceholderText('crm:suppliers.vatPlaceholder'), 'IT12345678901');
    await user.click(screen.getByRole('button', { name: 'common:buttons.save' }));

    await waitFor(() => expect(props.onAddSupplier).toHaveBeenCalledTimes(1));
    const payload = (props.onAddSupplier as ReturnType<typeof mock>).mock.calls[0]?.[0] as Record<
      string,
      unknown
    >;
    expect(payload).not.toHaveProperty('contacts');
    expect(payload).not.toHaveProperty('contactName');
    expect(payload).not.toHaveProperty('email');
    expect(payload).not.toHaveProperty('phone');
  }, 15_000);

  test('submits only changed supplier fields and their original values', async () => {
    const props = renderSuppliersView({
      suppliers: [{ ...supplier, notes: 'old', paymentTerms: '30 days' }],
      permissions: ['crm.suppliers_all.view', 'crm.suppliers_all.update'],
    });
    const user = userEvent.setup();
    await user.click(screen.getByText(supplier.name));
    await user.clear(await screen.findByDisplayValue('old'));
    await user.click(screen.getByRole('button', { name: 'common:buttons.update' }));
    await waitFor(() =>
      expect(props.onUpdateSupplier).toHaveBeenCalledWith(supplier.id, {
        notes: '',
        expected: { notes: 'old' },
      }),
    );
  }, 15_000);

  test('rejects legacy code formats when creating a supplier', async () => {
    const props = renderSuppliersView({
      suppliers: [],
      permissions: ['crm.suppliers.create'],
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'crm:suppliers.addSupplier' }));
    fireEvent.change(screen.getByPlaceholderText('crm:suppliers.codePlaceholder'), {
      target: { value: 'OLD/04' },
    });
    await user.click(screen.getByRole('button', { name: 'common:buttons.save' }));
    expect(await screen.findByText('crm:suppliers.codeInvalid')).toBeInTheDocument();
    expect(props.onAddSupplier).not.toHaveBeenCalled();
  });

  test('saves notes with a legacy supplier code but validates explicit replacements', async () => {
    const props = renderSuppliersView({
      suppliers: [{ ...supplier, supplierCode: 'OLD/04', notes: 'old' }],
      permissions: ['crm.suppliers_all.view', 'crm.suppliers_all.update'],
    });
    const user = userEvent.setup();
    await user.click(screen.getByText(supplier.name));
    const code = await screen.findByDisplayValue('OLD/04');
    const update = screen.getByRole('button', { name: 'common:buttons.update' });
    fireEvent.change(screen.getByDisplayValue('old'), { target: { value: 'new' } });
    fireEvent.change(code, { target: { value: 'NEW/04' } });
    await user.click(update);
    expect(await screen.findByText('crm:suppliers.codeInvalid')).toBeInTheDocument();
    expect(props.onUpdateSupplier).not.toHaveBeenCalled();

    fireEvent.change(code, { target: { value: 'OLD/04' } });
    await user.click(update);
    expect(props.onUpdateSupplier).toHaveBeenCalledTimes(1);
    expect(props.onUpdateSupplier).toHaveBeenCalledWith(supplier.id, {
      notes: 'new',
      expected: { notes: 'old' },
    });
  });

  test('closing an unchanged edit sends no stale values', async () => {
    const props = renderSuppliersView({
      permissions: ['crm.suppliers_all.view', 'crm.suppliers_all.update'],
    });
    const user = userEvent.setup();
    await user.click(screen.getByText(supplier.name));
    await user.click(await screen.findByRole('button', { name: 'common:buttons.update' }));
    await waitFor(() => expect(screen.queryByText('crm:suppliers.editSupplier')).toBeNull());
    expect(props.onUpdateSupplier).not.toHaveBeenCalled();
  });

  test('preserves unnamed legacy email and phone when contacts remain untouched', async () => {
    const legacySupplier: Supplier = {
      ...supplier,
      id: 'supplier-legacy',
      vatNumber: undefined,
      name: 'Legacy Supplier',
      contacts: [],
      contactName: undefined,
      email: 'legacy@example.test',
      phone: '555',
    };
    const props = renderSuppliersView({
      suppliers: [legacySupplier],
      permissions: ['crm.suppliers_all.view', 'crm.suppliers_all.update'],
    });
    const user = userEvent.setup();

    await user.click(screen.getByText('Legacy Supplier'));
    await screen.findByText('crm:suppliers.editSupplier');
    await user.type(screen.getByPlaceholderText('crm:suppliers.notesPlaceholder'), 'new');
    await user.click(screen.getByRole('button', { name: 'common:buttons.update' }));

    await waitFor(() => expect(props.onUpdateSupplier).toHaveBeenCalledTimes(1));
    const payload = (props.onUpdateSupplier as ReturnType<typeof mock>).mock
      .calls[0]?.[1] as Supplier;
    expect(payload).not.toHaveProperty('vatNumber');
    for (const key of ['pec', 'iban', 'website']) expect(payload).not.toHaveProperty(key);
    expect(payload).not.toHaveProperty('contacts');
    expect(payload).not.toHaveProperty('contactName');
    expect(payload).not.toHaveProperty('email');
    expect(payload).not.toHaveProperty('phone');
  }, 15_000);

  test('blocks submission when a partially filled contact has no name', async () => {
    const props = renderSuppliersView({
      suppliers: [],
      permissions: ['crm.suppliers.create', 'crm.suppliers.import'],
    });
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'crm:suppliers.addSupplier' }));
    await user.click(screen.getByRole('button', { name: 'crm:suppliers.addContact' }));
    await user.type(screen.getByPlaceholderText('crm:suppliers.rolePlaceholder'), 'Buyer');
    const saveButtons = screen.getAllByRole('button', { name: 'common:buttons.save' });
    await user.click(saveButtons[saveButtons.length - 1]);

    expect(props.onAddSupplier).not.toHaveBeenCalled();
    expect(screen.getByText('common:validation.required')).toBeInTheDocument();
  }, 15_000);

  test('automatically includes a complete pending contact draft in the supplier payload', async () => {
    const props = renderSuppliersView({
      suppliers: [],
      permissions: ['crm.suppliers.create', 'crm.suppliers.import'],
    });
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'crm:suppliers.addSupplier' }));
    await user.type(screen.getByPlaceholderText('crm:suppliers.codePlaceholder'), 'SUP-DRAFT');
    await user.type(screen.getByPlaceholderText('crm:suppliers.namePlaceholder'), 'Draft Supplier');
    await user.type(screen.getByPlaceholderText('crm:suppliers.vatPlaceholder'), 'IT12345678901');
    await user.click(screen.getByRole('button', { name: 'crm:suppliers.addContact' }));
    await user.type(
      screen.getByPlaceholderText('crm:suppliers.fullNamePlaceholder'),
      '  Pending Contact  ',
    );
    await user.type(
      screen.getByPlaceholderText('crm:suppliers.emailPlaceholder'),
      ' pending@example.test ',
    );

    const saveButtons = screen.getAllByRole('button', { name: 'common:buttons.save' });
    await user.click(saveButtons[saveButtons.length - 1]);

    await waitFor(() => expect(props.onAddSupplier).toHaveBeenCalledTimes(1));
    const payload = (props.onAddSupplier as ReturnType<typeof mock>).mock.calls[0]?.[0] as Supplier;
    expect(payload.contacts).toEqual([
      {
        fullName: 'Pending Contact',
        role: '',
        email: 'pending@example.test',
        phone: '',
      },
    ]);
    expect(payload.contactName).toBe('Pending Contact');
    expect(payload.email).toBe('pending@example.test');
    expect(payload.phone).toBe('');
  }, 15_000);

  test('adds and edits a contact while preserving the first contact as primary', async () => {
    const props = renderSuppliersView({
      permissions: ['crm.suppliers_all.view', 'crm.suppliers_all.update'],
    });
    const user = userEvent.setup();

    await user.click(screen.getByText('CloudSeat Licensing'));
    await screen.findByText('crm:suppliers.editSupplier');
    const lauraRow = (await screen.findByText('Laura Bianchi')).closest('tr');
    if (!lauraRow) throw new Error('secondary contact row not found');
    await user.click(within(lauraRow).getByRole('button', { name: 'table.rowActions' }));
    await user.click(await screen.findByRole('menuitem', { name: 'common:buttons.edit' }));

    const fullNameInput = await screen.findByPlaceholderText('crm:suppliers.fullNamePlaceholder');
    await user.clear(fullNameInput);
    await user.type(fullNameInput, 'Laura Neri');
    const draftPanel = fullNameInput.closest('.grid');
    if (!draftPanel) throw new Error('contact draft panel not found');
    await user.click(
      within(draftPanel as HTMLElement).getByRole('button', { name: 'common:buttons.update' }),
    );
    expect(screen.getByText('Laura Neri')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'crm:suppliers.addContact' }));
    await user.type(
      screen.getByPlaceholderText('crm:suppliers.fullNamePlaceholder'),
      'Marco Verdi',
    );
    await user.type(screen.getByPlaceholderText('crm:suppliers.rolePlaceholder'), 'Sales');
    await user.click(screen.getByRole('button', { name: 'common:buttons.save' }));
    expect(screen.getByText('Marco Verdi')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'common:buttons.update' }));

    await waitFor(() => expect(props.onUpdateSupplier).toHaveBeenCalledTimes(1));
    const payload = (props.onUpdateSupplier as ReturnType<typeof mock>).mock
      .calls[0]?.[1] as Supplier;
    expect(payload.contacts).toHaveLength(3);
    expect(payload.contacts?.[1]?.fullName).toBe('Laura Neri');
    expect(payload.contacts?.[2]).toEqual({
      fullName: 'Marco Verdi',
      role: 'Sales',
      email: '',
      phone: '',
    });
    expect(payload.contactName).toBe('Andrea Monti');
    expect(payload.email).toBe('channel@cloudseat.dev');
    expect(payload.phone).toBe('+39 06 7700 2002');
  });

  test('removes a secondary contact', async () => {
    const props = renderSuppliersView({
      permissions: ['crm.suppliers_all.view', 'crm.suppliers_all.update'],
    });
    const user = userEvent.setup();

    await user.click(screen.getByText('CloudSeat Licensing'));
    await screen.findByText('crm:suppliers.editSupplier');

    const lauraRow = (await screen.findByText('Laura Bianchi')).closest('tr');
    if (!lauraRow) throw new Error('secondary contact row not found');
    await user.click(within(lauraRow).getByRole('button', { name: 'table.rowActions' }));
    await user.click(await screen.findByRole('menuitem', { name: 'common:buttons.delete' }));
    expect(screen.queryByText('Laura Bianchi')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'common:buttons.update' }));
    await waitFor(() => expect(props.onUpdateSupplier).toHaveBeenCalledTimes(1));
    const payload = (props.onUpdateSupplier as ReturnType<typeof mock>).mock
      .calls[0]?.[1] as Supplier;
    expect(payload.contacts).toHaveLength(1);
    expect(payload.contacts?.[0]?.fullName).toBe('Andrea Monti');
  });
});
