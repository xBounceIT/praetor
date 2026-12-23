import type {
  BulkClientCreateInput,
  BulkClientCreateResponse,
  Client,
  ClientConfigurationOption,
  ClientProfileOption,
  ClientProfileOptionCategory,
  ClientProfileOptionsByCategory,
} from '../../types';
import { fetchApi } from './client';
import { normalizeClient } from './normalizers';

const normalizeClientPayload = (payload: Partial<Client>): Partial<Client> => {
  const normalized = { ...payload };

  for (const [key, value] of Object.entries(normalized)) {
    if (value === undefined) {
      delete normalized[key as keyof Client];
    }
  }

  return normalized;
};

export const clientsApi = {
  listClassifications: (signal?: AbortSignal) =>
    fetchApi<ClientConfigurationOption[]>('/clients/classifications', { signal }),

  saveClassification: (name: string, id?: string) =>
    fetchApi<ClientConfigurationOption>(
      id ? `/clients/classifications/${encodeURIComponent(id)}` : '/clients/classifications',
      {
        method: id ? 'PUT' : 'POST',
        body: JSON.stringify({ name }),
      },
    ),

  deleteClassification: (id: string) =>
    fetchApi<void>(`/clients/classifications/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  list: (): Promise<Client[]> =>
    fetchApi<Client[]>('/clients').then((clients) => clients.map(normalizeClient)),

  create: (clientData: Partial<Client>): Promise<Client> =>
    fetchApi<Client>('/clients', {
      method: 'POST',
      body: JSON.stringify(normalizeClientPayload(clientData)),
    }).then(normalizeClient),

  createBulk: (clients: BulkClientCreateInput[]): Promise<BulkClientCreateResponse> =>
    fetchApi<BulkClientCreateResponse>('/clients/bulk', {
      method: 'POST',
      body: JSON.stringify({ clients }),
    }).then((response) => ({
      ...response,
      results: response.results.map((result) =>
        result.success ? { ...result, client: normalizeClient(result.client) } : result,
      ),
    })),

  update: (id: string, updates: Partial<Client>): Promise<Client> =>
    fetchApi<Client>(`/clients/${id}`, {
      method: 'PUT',
      body: JSON.stringify(normalizeClientPayload(updates)),
    }).then(normalizeClient),

  delete: (id: string): Promise<void> => fetchApi(`/clients/${id}`, { method: 'DELETE' }),

  listProfileOptions: (category: ClientProfileOptionCategory): Promise<ClientProfileOption[]> =>
    fetchApi<ClientProfileOption[]>(`/clients/profile-options/${encodeURIComponent(category)}`),

  listAllProfileOptions: async (): Promise<ClientProfileOptionsByCategory> => {
    const [sector, numberOfEmployees, revenue, officeCountRange] = await Promise.all([
      clientsApi.listProfileOptions('sector'),
      clientsApi.listProfileOptions('numberOfEmployees'),
      clientsApi.listProfileOptions('revenue'),
      clientsApi.listProfileOptions('officeCountRange'),
    ]);

    return {
      sector,
      numberOfEmployees,
      revenue,
      officeCountRange,
    };
  },

  createProfileOption: (
    category: ClientProfileOptionCategory,
    value: string,
    sortOrder?: number,
  ): Promise<ClientProfileOption> =>
    fetchApi<ClientProfileOption>(`/clients/profile-options/${encodeURIComponent(category)}`, {
      method: 'POST',
      body: JSON.stringify({ value, sortOrder }),
    }),

  updateProfileOption: (
    category: ClientProfileOptionCategory,
    id: string,
    updates: { value: string; sortOrder?: number },
  ): Promise<ClientProfileOption> =>
    fetchApi<ClientProfileOption>(
      `/clients/profile-options/${encodeURIComponent(category)}/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify(updates),
      },
    ),

  deleteProfileOption: (category: ClientProfileOptionCategory, id: string): Promise<void> =>
    fetchApi(`/clients/profile-options/${encodeURIComponent(category)}/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
};
