import { describe, expect, mock, test } from 'bun:test';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useInbox } from '../hooks/useInbox';
import type { Notification } from '../types';

type NotificationsListResult = { notifications: Notification[]; unreadCount: number };

let resolveList: ((value: NotificationsListResult) => void) | null = null;
const apiList = mock(
  (): Promise<NotificationsListResult> =>
    new Promise<NotificationsListResult>((resolve) => {
      resolveList = resolve;
    }),
);

const api = {
  list: apiList,
  markAsRead: async () => ({ success: true }),
  markAllAsRead: async () => ({ success: true }),
  delete: async () => {},
};

function useNotificationsPolling(currentUser: { id: string } | null) {
  const { notifications, unreadCount } = useInbox(currentUser?.id, api, () => {});
  return { state: { items: notifications, unreadCount } };
}

const makeNotification = (id: string, isRead = false): Notification => ({
  id,
  userId: 'u1',
  type: 'generic',
  title: `notification ${id}`,
  isRead,
  createdAt: 0,
});

describe('App notifications polling cancellation (#618)', () => {
  test('in-flight list() that resolves after logout does not overwrite cleared state', async () => {
    apiList.mockClear();
    resolveList = null;

    const { result, rerender } = renderHook(
      ({ user }: { user: { id: string } | null }) => {
        // react-doctor-disable-next-line react-doctor/no-impure-state-updater -- renderHook callback invokes the hook under test; it is not a state updater.
        return useNotificationsPolling(user);
      },
      { initialProps: { user: { id: 'u1' } as { id: string } | null } },
    );

    await waitFor(() => expect(apiList).toHaveBeenCalledTimes(1));
    const pendingResolve = resolveList as ((value: NotificationsListResult) => void) | null;
    if (!pendingResolve) throw new Error('expected list() to have stored its resolver');

    rerender({ user: null });
    expect(result.current.state).toEqual({ items: [], unreadCount: 0 });

    await act(async () => {
      pendingResolve({
        notifications: [makeNotification('stale-1'), makeNotification('stale-2')],
        unreadCount: 2,
      });
    });

    expect(result.current.state).toEqual({ items: [], unreadCount: 0 });
  });

  // Positive control: guards against a future regression where the
  // cancellation flag is always-firing (e.g. flipped on the wrong code path)
  // which would silently break the steady-state polling.
  test('resolved list() applies to state when the user stays logged in', async () => {
    apiList.mockClear();
    resolveList = null;

    const { result } = renderHook(() => useNotificationsPolling({ id: 'u1' }));

    await waitFor(() => expect(apiList).toHaveBeenCalledTimes(1));
    const pendingResolve = resolveList as ((value: NotificationsListResult) => void) | null;
    if (!pendingResolve) throw new Error('expected list() to have stored its resolver');

    await act(async () => {
      pendingResolve({
        notifications: [makeNotification('n1'), makeNotification('n2', true)],
        unreadCount: 1,
      });
    });

    expect(result.current.state.items.map((n) => n.id)).toEqual(['n1', 'n2']);
    expect(result.current.state.unreadCount).toBe(1);
  });
});
