import type { SupplierInvoice } from '../../types';
import { fetchApi } from './client';
import { normalizeSupplierInvoice } from './normalizers';
import { encodePathSegment } from './path';

const supplierInvoicePath = (id: string): string =>
  `/accounting/supplier-invoices/${encodePathSegment(id)}`;

export type SupplierIntent = { key: string; expectedUpdatedAt?: number };
const headers = (intent?: SupplierIntent) =>
  intent ? { 'Idempotency-Key': intent.key } : undefined;
const version = (intent?: SupplierIntent) =>
  intent?.expectedUpdatedAt === undefined ? '' : '?expectedUpdatedAt=' + intent.expectedUpdatedAt;
export const supplierInvoicesApi = {
  list: (): Promise<SupplierInvoice[]> =>
    fetchApi<SupplierInvoice[]>('/accounting/supplier-invoices').then((invoices) =>
      invoices.map(normalizeSupplierInvoice),
    ),

  create: (
    invoiceData: Partial<SupplierInvoice>,
    intent?: SupplierIntent,
  ): Promise<SupplierInvoice> =>
    fetchApi<SupplierInvoice>('/accounting/supplier-invoices', {
      headers: headers(intent),
      method: 'POST',
      body: JSON.stringify(invoiceData),
    }).then(normalizeSupplierInvoice),

  update: (
    id: string,
    updates: Partial<SupplierInvoice>,
    intent?: SupplierIntent,
  ): Promise<SupplierInvoice> =>
    fetchApi<SupplierInvoice>(supplierInvoicePath(id) + version(intent), {
      headers: headers(intent),
      method: 'PUT',
      body: JSON.stringify(updates),
    }).then(normalizeSupplierInvoice),

  delete: (id: string, intent?: SupplierIntent): Promise<void> =>
    fetchApi(supplierInvoicePath(id) + version(intent), {
      headers: headers(intent),
      method: 'DELETE',
    }),
};
