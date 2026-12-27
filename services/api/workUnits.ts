import type { WorkUnit, WorkUnitMutationPayload } from '../../types';
import { fetchApi } from './client';

export const workUnitsApi = {
  list: (signal?: AbortSignal): Promise<WorkUnit[]> => fetchApi('/work-units', { signal }),

  create: (data: WorkUnitMutationPayload, key: string): Promise<WorkUnit> =>
    fetchApi('/work-units', {
      method: 'POST',
      headers: { 'Idempotency-Key': key },
      body: JSON.stringify(data),
    }),

  update: (id: string, updates: WorkUnitMutationPayload, key: string): Promise<WorkUnit> =>
    fetchApi(`/work-units/${id}`, {
      method: 'PUT',
      headers: { 'Idempotency-Key': key },
      body: JSON.stringify(updates),
    }),

  delete: (id: string, version: string | undefined, key: string): Promise<void> =>
    fetchApi(`/work-units/${id}?expectedVersion=${encodeURIComponent(version ?? '')}`, {
      method: 'DELETE',
      headers: { 'Idempotency-Key': key },
    }),

  getUsers: (id: string, signal?: AbortSignal): Promise<string[]> =>
    fetchApi(`/work-units/${id}/users`, { signal }),

  updateUsers: (
    id: string,
    userIds: string[],
    expectedUserIds: string[],
    key: string,
  ): Promise<void> =>
    fetchApi(`/work-units/${id}/users`, {
      method: 'POST',
      headers: { 'Idempotency-Key': key },
      body: JSON.stringify({ userIds, expectedUserIds }),
    }),
};
