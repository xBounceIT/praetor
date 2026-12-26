import type { Resale, ResaleActivity, ResaleCategory, ResaleOrderOption } from '../../types';
import { fetchApi } from './client';
import {
  normalizeResale,
  normalizeResaleCategory,
  normalizeResaleOrderOption,
} from './normalizers';

export type UpsertResaleActivityBody = Omit<
  ResaleActivity,
  'id' | 'resaleId' | 'categoryName' | 'createdAt' | 'updatedAt'
>;

export type CreateResaleBody = {
  clientOrderId: string;
  supplierOrderId: string;
  startDate: string;
  dueDate: string;
  notes?: string | null;
  activities: UpsertResaleActivityBody[];
};

export type UpdateResaleBody = Omit<CreateResaleBody, 'activities'>;

export type ResaleIntent = { key: string; expectedUpdatedAt?: number };

const versionQuery = (intent?: ResaleIntent) =>
  intent?.expectedUpdatedAt === undefined ? '' : `?expectedUpdatedAt=${intent.expectedUpdatedAt}`;
const headers = (intent?: ResaleIntent) => (intent ? { 'Idempotency-Key': intent.key } : undefined);

export const resalesApi = {
  list: (): Promise<Resale[]> =>
    fetchApi<Resale[]>('/projects/resales').then((items) => items.map(normalizeResale)),

  listCategories: (): Promise<ResaleCategory[]> =>
    fetchApi<ResaleCategory[]>('/projects/resales/categories').then((items) =>
      items.map(normalizeResaleCategory),
    ),

  listOrderOptions: (): Promise<ResaleOrderOption[]> =>
    fetchApi<ResaleOrderOption[]>('/projects/resales/order-options').then((items) =>
      items.map(normalizeResaleOrderOption),
    ),

  create: (data: CreateResaleBody, intent?: ResaleIntent): Promise<Resale> =>
    fetchApi<Resale>('/projects/resales', {
      headers: headers(intent),
      method: 'POST',
      body: JSON.stringify(data),
    }).then(normalizeResale),

  update: (
    id: string,
    updates: Partial<UpdateResaleBody>,
    intent?: ResaleIntent,
  ): Promise<Resale> =>
    fetchApi<Resale>(`/projects/resales/${id}${versionQuery(intent)}`, {
      headers: headers(intent),
      method: 'PUT',
      body: JSON.stringify(updates),
    }).then(normalizeResale),

  delete: (id: string, intent?: ResaleIntent): Promise<void> =>
    fetchApi(`/projects/resales/${id}${versionQuery(intent)}`, {
      headers: headers(intent),
      method: 'DELETE',
    }),

  createActivity: (
    resaleId: string,
    data: UpsertResaleActivityBody,
    intent?: ResaleIntent,
  ): Promise<Resale> =>
    fetchApi<Resale>(`/projects/resales/${resaleId}/activities`, {
      headers: headers(intent),
      method: 'POST',
      body: JSON.stringify(data),
    }).then(normalizeResale),

  updateActivity: (
    resaleId: string,
    activityId: string,
    updates: Partial<UpsertResaleActivityBody>,
    intent?: ResaleIntent,
  ): Promise<Resale> =>
    fetchApi<Resale>(
      `/projects/resales/${resaleId}/activities/${activityId}${versionQuery(intent)}`,
      {
        headers: headers(intent),
        method: 'PUT',
        body: JSON.stringify(updates),
      },
    ).then(normalizeResale),

  deleteActivity: (resaleId: string, activityId: string, intent?: ResaleIntent): Promise<Resale> =>
    fetchApi<Resale>(
      `/projects/resales/${resaleId}/activities/${activityId}${versionQuery(intent)}`,
      {
        headers: headers(intent),
        method: 'DELETE',
      },
    ).then(normalizeResale),

  createCategory: (name: string, intent?: ResaleIntent): Promise<ResaleCategory> =>
    fetchApi<ResaleCategory>('/projects/resales/categories', {
      headers: headers(intent),
      method: 'POST',
      body: JSON.stringify({ name }),
    }).then(normalizeResaleCategory),

  updateCategory: (id: string, name: string, intent?: ResaleIntent): Promise<ResaleCategory> =>
    fetchApi<ResaleCategory>(`/projects/resales/categories/${id}${versionQuery(intent)}`, {
      headers: headers(intent),
      method: 'PUT',
      body: JSON.stringify({ name }),
    }).then(normalizeResaleCategory),

  deleteCategory: (id: string, intent?: ResaleIntent): Promise<void> =>
    fetchApi(`/projects/resales/categories/${id}${versionQuery(intent)}`, {
      headers: headers(intent),
      method: 'DELETE',
    }),
};
