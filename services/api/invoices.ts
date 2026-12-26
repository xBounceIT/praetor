import type { Invoice } from '../../types';
import { fetchApi } from './client';
import { type CustomerIntent, intentHeaders, precondition } from './customerIntent';
import { normalizeInvoice } from './normalizers';
import { encodePathSegment } from './path';

const invoicePath = (id: string): string => `/invoices/${encodePathSegment(id)}`;

export const invoicesApi = {
  list: (): Promise<Invoice[]> =>
    fetchApi<Invoice[]>('/invoices').then((invoices) => invoices.map(normalizeInvoice)),

  create: (invoiceData: Partial<Invoice>, intent?: CustomerIntent): Promise<Invoice> =>
    fetchApi<Invoice>('/invoices', {
      ...intentHeaders(intent),
      method: 'POST',
      body: JSON.stringify(invoiceData),
    }).then(normalizeInvoice),

  update: (id: string, updates: Partial<Invoice>, intent?: CustomerIntent): Promise<Invoice> =>
    fetchApi<Invoice>(invoicePath(id) + precondition(intent), {
      ...intentHeaders(intent),
      method: 'PUT',
      body: JSON.stringify(updates),
    }).then(normalizeInvoice),

  delete: (id: string, intent?: CustomerIntent): Promise<void> =>
    fetchApi(invoicePath(id) + precondition(intent), {
      ...intentHeaders(intent),
      method: 'DELETE',
    }),
};
