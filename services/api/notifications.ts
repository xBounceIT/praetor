import type { Notification } from '../../types';
import { fetchApi } from './client';

export const notificationsApi = {
  list: (): Promise<{ notifications: Notification[]; unreadCount: number }> =>
    fetchApi('/notifications'),

  markAsRead: (id: string): Promise<{ success: boolean }> =>
    fetchApi(`/notifications/${id}/read`, { method: 'PUT' }),

  markAllAsRead: (key: string): Promise<{ success: boolean }> =>
    fetchApi('/notifications/read-all', { method: 'PUT', headers: { 'Idempotency-Key': key } }),

  delete: (id: string): Promise<void> => fetchApi(`/notifications/${id}`, { method: 'DELETE' }),
};
