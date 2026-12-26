import type { EmployeeType, User } from '../../types';
import { fetchApi } from './client';
import { normalizeUser } from './normalizers';

export type EmployeeIntent = {
  key: string;
  expectedHr: Record<string, unknown>;
  expectedHourlyCostPeriods?: User['hourlyCostPeriods'];
};
export const employeesApi = {
  create: (
    data: {
      name: string;
      employeeType: EmployeeType;
      costPerHour?: number;
    } & Partial<User>,
  ): Promise<User> =>
    fetchApi<User>('/users', {
      method: 'POST',
      body: JSON.stringify(data),
    }).then(normalizeUser),

  update: (id: string, updates: Partial<User>, intent?: EmployeeIntent): Promise<User> =>
    fetchApi<User>(`/users/${id}`, {
      method: 'PUT',
      headers: intent ? { 'Idempotency-Key': intent.key } : undefined,
      body: JSON.stringify(
        intent
          ? {
              ...updates,
              expectedHr: intent.expectedHr,
              expectedHourlyCostPeriods: intent.expectedHourlyCostPeriods,
            }
          : updates,
      ),
    }).then(normalizeUser),

  delete: (id: string): Promise<void> => fetchApi(`/users/${id}`, { method: 'DELETE' }),
};
