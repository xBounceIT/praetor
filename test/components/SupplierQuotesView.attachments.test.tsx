import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import type {
  Client,
  Product,
  Supplier,
  SupplierQuote,
  SupplierQuoteAttachment,
} from '../../types';
import { installI18nMock } from '../helpers/i18n';
import { render } from '../helpers/render';

installI18nMock();

const { supplierQuotesApi } = await import('../../services/api/supplierQuotes');
const SupplierQuotesView = (await import('../../components/sales/SupplierQuotesView')).default;

const supplier: Supplier = { id: 'sup-1', name: 'Acme Supplies' };
// A customer is mandatory on every supplier quote (issue #777), so the create flow needs one to pick.
const clients: Client[] = [{ id: 'cli-1', name: 'Globex Corp' }];
const products: Product[] = [];

// The server-assigned id deliberately differs from the code typed below, so the test proves the
// upload targets the id returned by onAddQuote rather than the raw form value.
const createdQuote: SupplierQuote = {
  id: 'SQ-SERVER-ID',
  supplierId: 'sup-1',
  supplierName: 'Acme Supplies',
  items: [],
  paymentTerms: 'immediate',
  status: 'draft',
  expirationDate: '2026-12-31',
  createdAt: 1_700_000_000_000,
  updatedAt: 1_700_000_000_000,
};

const onAddQuote = mock((_data: Partial<SupplierQuote>) => Promise.resolve(createdQuote));

const baseProps = {
  quotes: [] as SupplierQuote[],
  suppliers: [supplier],
  clients,
  products,
  onAddQuote,
  onUpdateQuote: () => Promise.resolve(),
  onDeleteQuote: () => Promise.resolve(),
  currency: 'EUR',
};

const file = new File(['data'], 'offer.xlsx', {
  type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
});

const attachment: SupplierQuoteAttachment = {
  id: 'sqa-1',
  quoteId: createdQuote.id,
  fileName: file.name,
  mimeType: file.type,
  fileSize: file.size,
  uploadedByUserId: null,
  createdAt: createdQuote.updatedAt,
};

beforeEach(() => {
  onAddQuote.mockClear();
});

afterEach(() => {
  document.body.style.overflow = '';
});

describe('<SupplierQuotesView /> create with staged attachments (issue #781)', () => {
  test('keeps the shared attachment list connected to the quote API', async () => {
    const client = await import('../../services/api/client');
    using request = spyOn(client, 'fetchApi').mockResolvedValue([attachment]);
    expect(await supplierQuotesApi.listAttachments(createdQuote.id)).toEqual([attachment]);
    expect(request).toHaveBeenCalledWith('/sales/supplier-quotes/SQ-SERVER-ID/attachments');
  });

  test('uploads files staged during creation to the new quote once it is saved', async () => {
    render(<SupplierQuotesView {...baseProps} />);

    // Open the New-quote dialog.
    fireEvent.click(screen.getByText('sales:supplierQuotes.addQuote'));

    // Choose the supplier (searchable combobox), which the form requires.
    fireEvent.click(document.getElementById('supplier-quote-supplier') as HTMLElement);
    fireEvent.click(screen.getByText('Acme Supplies'));

    // A customer is also required (issue #777).
    fireEvent.click(document.getElementById('supplier-quote-client') as HTMLElement);
    fireEvent.click(screen.getByText('Globex Corp'));

    // Quote code is required (intentionally different from the server-assigned id).
    fireEvent.change(document.getElementById('supplier-quote-code') as HTMLInputElement, {
      target: { value: 'SQ-TYPED-CODE' },
    });

    // At least one line item is required.
    fireEvent.click(screen.getByText('sales:supplierQuotes.addItem'));
    fireEvent.change(screen.getAllByRole('textbox', { name: 'sales:supplierQuotes.qty' })[0], {
      target: { value: '1' },
    });
    fireEvent.change(
      screen.getAllByRole('textbox', { name: 'sales:supplierQuotes.listPrice' })[0],
      { target: { value: '100' } },
    );

    // Stage a file before the quote exists.
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, {
      target: { files: [file] },
    });

    // Scope the spy to this save. Module replacements leak into other Bun test files.
    using uploadAttachmentMock = spyOn(supplierQuotesApi, 'uploadAttachment').mockResolvedValue(
      attachment,
    );
    fireEvent.click(screen.getByText('common:buttons.save'));

    await waitFor(() => expect(onAddQuote).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(uploadAttachmentMock).toHaveBeenCalledTimes(1));
    // The staged file is uploaded against the id returned by onAddQuote, not the typed code.
    expect(uploadAttachmentMock.mock.calls[0][1]).toBe(file);
    expect(uploadAttachmentMock).toHaveBeenCalledWith('SQ-SERVER-ID', file, {
      key: expect.any(String),
      expectedUpdatedAt: createdQuote.updatedAt,
    });
  });
});
