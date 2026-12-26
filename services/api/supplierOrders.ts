import type { SupplierOrderVersion, SupplierOrderVersionRow, SupplierSaleOrder } from '../../types';
import { fetchApi } from './client';
import { normalizeSupplierSaleOrder } from './normalizers';
import { encodePathSegment } from './path';

const supplierOrderPath = (id: string): string =>
  `/accounting/supplier-orders/${encodePathSegment(id)}`;

export type OrderIntent = { key: string; expectedUpdatedAt?: number };
const headers = (intent?: OrderIntent) => (intent ? { 'Idempotency-Key': intent.key } : undefined);
const version = (intent?: OrderIntent) =>
  intent?.expectedUpdatedAt === undefined ? '' : '?expectedUpdatedAt=' + intent.expectedUpdatedAt;
export const supplierOrdersApi = {
  listSentTotals: (signal: AbortSignal) =>
    fetchApi<{ supplierId: string; total: number }[]>('/accounting/supplier-orders/sent-totals', {
      signal,
    }),

  list: (): Promise<SupplierSaleOrder[]> =>
    fetchApi<SupplierSaleOrder[]>('/accounting/supplier-orders').then((orders) =>
      orders.map(normalizeSupplierSaleOrder),
    ),

  create: (
    orderData: Partial<SupplierSaleOrder>,
    intent?: OrderIntent,
  ): Promise<SupplierSaleOrder> =>
    fetchApi<SupplierSaleOrder>('/accounting/supplier-orders', {
      headers: headers(intent),
      method: 'POST',
      body: JSON.stringify(orderData),
    }).then(normalizeSupplierSaleOrder),

  update: (
    id: string,
    updates: Partial<SupplierSaleOrder>,
    intent?: OrderIntent,
  ): Promise<SupplierSaleOrder> =>
    fetchApi<SupplierSaleOrder>(supplierOrderPath(id) + version(intent), {
      headers: headers(intent),
      method: 'PUT',
      body: JSON.stringify(updates),
    }).then(normalizeSupplierSaleOrder),

  delete: (id: string, intent?: OrderIntent): Promise<void> =>
    fetchApi(supplierOrderPath(id) + version(intent), {
      headers: headers(intent),
      method: 'DELETE',
    }),

  listVersions: (id: string): Promise<SupplierOrderVersionRow[]> =>
    fetchApi<SupplierOrderVersionRow[]>(`${supplierOrderPath(id)}/versions`),

  getVersion: (id: string, versionId: string): Promise<SupplierOrderVersion> =>
    fetchApi<SupplierOrderVersion>(
      `${supplierOrderPath(id)}/versions/${encodePathSegment(versionId)}`,
    ),

  restoreVersion: (
    id: string,
    versionId: string,
    intent?: OrderIntent,
  ): Promise<SupplierSaleOrder> =>
    fetchApi<SupplierSaleOrder>(
      `${supplierOrderPath(id)}/versions/${encodePathSegment(versionId)}/restore` + version(intent),
      { headers: headers(intent), method: 'POST' },
    ).then(normalizeSupplierSaleOrder),
};
