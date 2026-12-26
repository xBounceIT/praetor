import { describe, expect, mock, test } from 'bun:test';
import { act, renderHook, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { useInbox } from '../hooks/useInbox';
import { ApiError } from '../services/api/client';
import type { Notification } from '../types';

function item(id: string, isRead = false, userId = 'u1'): Notification {
  return { id, userId, type: 'test', title: id, isRead, createdAt: 1 };
}

function page(...notifications: Notification[]) {
  return { notifications, unreadCount: notifications.filter((n) => !n.isRead).length };
}

function fixture() {
  const api = {
    list: mock(async () => page(item('read', true), item('first'), item('second'))),
    delete: mock(async (_id: string, _key?: string): Promise<void> => {}),
    markAsRead: mock(async (_id: string, _key?: string) => ({ success: true })),
    markAllAsRead: mock(async (_key: string) => ({ success: true })),
  };
  const failure = mock(() => {});
  const hook = renderHook(
    ({ user }: { user: string | undefined }) => useInbox(user, api, failure),
    { initialProps: { user: 'u1' as string | undefined }, wrapper: StrictMode },
  );
  return { ...hook, api, failure };
}

describe('App inbox', () => {
  test('stable delete reconciles the badge with concurrent reads and newly delivered rows (#513)', async () => {
    const { result, api, rerender } = fixture();
    const remove = result.current.handleDeleteNotification;
    await waitFor(() => expect(result.current.unreadCount).toBe(2));
    api.list.mockResolvedValue(page(item('first'), item('second')));
    await act(() => remove('read'));
    expect(result.current.unreadCount).toBe(2);
    api.list.mockResolvedValue(page(item('second'), item('new')));
    await act(() => remove('first'));
    expect(result.current.notifications.map((n) => n.id)).toEqual(['second', 'new']);
    expect(result.current.unreadCount).toBe(2);
    api.list.mockResolvedValue(page(item('new')));
    await act(() => remove('second'));
    expect(result.current.unreadCount).toBe(1);
    rerender({ user: 'u1' });
    expect(result.current.handleDeleteNotification).toBe(remove);
  });

  test('double click and lost response keep one UUID until the retry completes', async () => {
    const { result, api, failure } = fixture();
    const pending = Promise.withResolvers<void>();
    api.delete.mockImplementationOnce(() => pending.promise);
    await act(async () => {
      const first = result.current.handleDeleteNotification('first');
      await result.current.handleDeleteNotification('first');
      expect(api.delete).toHaveBeenCalledTimes(1);
      pending.reject(new Error('timeout'));
      await first;
    });
    expect(failure).toHaveBeenCalledTimes(1);
    await act(() => result.current.handleDeleteNotification('first'));
    await act(() => result.current.handleDeleteNotification('second'));
    const keys = api.delete.mock.calls.map(([, key]) => key);
    expect(keys[0]).toBeString();
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  test('a 404 from another tab removing a notification reconciles the stale row', async () => {
    const { result, api, failure } = fixture();
    await waitFor(() => expect(result.current.unreadCount).toBe(2));
    api.delete.mockRejectedValueOnce(new ApiError('Gone', 404));
    api.list.mockResolvedValue(page(item('second')));
    await act(() => result.current.handleDeleteNotification('first'));
    expect(result.current.notifications.map((n) => n.id)).toEqual(['second']);
    expect(result.current.unreadCount).toBe(1);
    expect(failure).not.toHaveBeenCalled();
  });

  test('read-all keeps later deliveries unread and new user actions get fresh keys', async () => {
    const { result, api } = fixture();
    api.markAllAsRead.mockRejectedValueOnce(new Error('lost'));
    api.list.mockResolvedValue(page(item('later')));
    await act(() => result.current.handleMarkAllNotificationsAsRead());
    await act(() => result.current.handleMarkAllNotificationsAsRead());
    expect(result.current.unreadCount).toBe(1);
    await act(() => result.current.handleMarkAllNotificationsAsRead());
    const keys = api.markAllAsRead.mock.calls.map(([key]) => key);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  test('a delayed list cannot undo a newer update or repopulate a logged-out session (#618)', async () => {
    const { result, api, rerender, failure } = fixture();
    const stale = Promise.withResolvers<ReturnType<typeof page>>();
    api.list.mockImplementationOnce(() => stale.promise);
    const first = result.current.handleMarkNotificationAsRead('first');
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(3));
    api.list.mockResolvedValue(page(item('first', true)));
    await act(() => result.current.handleDeleteNotification('second'));
    await act(async () => {
      stale.resolve(page(item('first'), item('second')));
      await first;
    });
    expect(result.current.unreadCount).toBe(0);
    expect(failure).not.toHaveBeenCalled();
    const late = Promise.withResolvers<ReturnType<typeof page>>();
    api.list.mockImplementationOnce(() => late.promise);
    const read = result.current.handleMarkNotificationAsRead('first');
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(5));
    rerender({ user: undefined });
    await act(async () => {
      late.resolve(page(item('private')));
      await read;
    });
    expect(result.current.notifications).toEqual([]);
    expect(failure).not.toHaveBeenCalled();
  });
});
