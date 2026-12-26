import type { Notification } from '../../types';
import { fetchApi } from './client';
import { encodePathSegment } from './path';

const inboxHeaders = (owner?: string, key?: string) => ({
  ...(owner && { 'X-Praetor-Inbox-Owner': encodeURIComponent(owner) }),
  ...(key && { 'Idempotency-Key': key }),
});

export const notificationsApi = {
  list: (owner?: string): Promise<{ notifications: Notification[]; unreadCount: number }> =>
    fetchApi('/notifications', { headers: inboxHeaders(owner) }),

  markAsRead: (id: string, key?: string, owner?: string): Promise<{ success: boolean }> =>
    fetchApi(`/notifications/${encodePathSegment(id)}/read`, {
      method: 'PUT',
      headers: inboxHeaders(owner, key),
    }),

  markAllAsRead: (key: string, owner?: string): Promise<{ success: boolean }> =>
    fetchApi('/notifications/read-all', { method: 'PUT', headers: inboxHeaders(owner, key) }),

  delete: (id: string, key?: string, owner?: string): Promise<void> =>
    fetchApi(`/notifications/${encodePathSegment(id)}`, {
      method: 'DELETE',
      headers: inboxHeaders(owner, key),
    }),
};
