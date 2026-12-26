import type { ClientsOrder, OrderVersion, OrderVersionRow } from '../../types';
import { fetchApi } from './client';
import { type CustomerIntent, intentHeaders, precondition } from './customerIntent';
import { normalizeClientsOrder } from './normalizers';
import { encodePathSegment } from './path';

export const clientsOrdersApi = {
  list: (): Promise<ClientsOrder[]> =>
    fetchApi<ClientsOrder[]>('/clients-orders').then((orders) => orders.map(normalizeClientsOrder)),

  create: (orderData: Partial<ClientsOrder>, intent?: CustomerIntent): Promise<ClientsOrder> =>
    fetchApi<ClientsOrder>('/clients-orders', {
      ...intentHeaders(intent),
      method: 'POST',
      body: JSON.stringify(orderData),
    }).then(normalizeClientsOrder),

  update: (
    id: string,
    updates: Partial<ClientsOrder>,
    intent?: CustomerIntent,
  ): Promise<ClientsOrder> =>
    fetchApi<ClientsOrder>(`/clients-orders/${encodePathSegment(id)}${precondition(intent)}`, {
      ...intentHeaders(intent),
      method: 'PUT',
      body: JSON.stringify(updates),
    }).then(normalizeClientsOrder),

  delete: (id: string, intent?: CustomerIntent): Promise<void> =>
    fetchApi(`/clients-orders/${encodePathSegment(id)}${precondition(intent)}`, {
      ...intentHeaders(intent),
      method: 'DELETE',
    }),

  listVersions: (id: string): Promise<OrderVersionRow[]> =>
    fetchApi<OrderVersionRow[]>(`/clients-orders/${encodePathSegment(id)}/versions`),

  getVersion: (id: string, versionId: string): Promise<OrderVersion> =>
    fetchApi<OrderVersion>(
      `/clients-orders/${encodePathSegment(id)}/versions/${encodePathSegment(versionId)}`,
    ),

  restoreVersion: (id: string, versionId: string, intent?: CustomerIntent): Promise<ClientsOrder> =>
    fetchApi<ClientsOrder>(
      `/clients-orders/${encodePathSegment(id)}/versions/${encodePathSegment(versionId)}/restore${precondition(intent)}`,
      { ...intentHeaders(intent), method: 'POST' },
    ).then(normalizeClientsOrder),
};
