import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { ApiError } from '../services/api/client';
import type { notificationsApi } from '../services/api/notifications';
import type { Notification } from '../types';
import { createBrowserUuid } from '../utils/browserUuid';

type Inbox = { notifications: Notification[]; unreadCount: number };
type Action = 'read' | 'delete' | 'read-all';
type Intent = { key: string; busy: boolean; started: number };
const empty: Inbox = { notifications: [], unreadCount: 0 };
const receiptLifetime = 24 * 60 * 60 * 1000;

export function useInbox(
  userId: string | undefined,
  api: typeof notificationsApi,
  onFailure: () => void,
) {
  const [state, setState] = useState<{ owner: string; inbox: Inbox } | null>(null);
  const session = useRef<{
    owner: string;
    intents: Map<string, Intent>;
    refresh: () => Promise<boolean>;
    channel?: BroadcastChannel;
  } | null>(null);

  useLayoutEffect(() => {
    if (!userId) {
      setState(null);
      return;
    }
    let revision = 0;
    let active = true;
    const refresh = async () => {
      const current = ++revision;
      try {
        const inbox = await api.list(userId);
        if (!active) return false;
        // A superseding refresh owns reconciliation. Never apply an older snapshot.
        if (current !== revision) return true;
        // A different account can sign in via another tab sharing the session cookie.
        if (inbox.notifications.some((item) => item.userId !== userId)) {
          setState(null);
          return false;
        }
        setState({ owner: userId, inbox });
        return true;
      } catch (error) {
        if (
          active &&
          current === revision &&
          error instanceof ApiError &&
          [401, 403, 409].includes(error.status)
        )
          setState(null);
        return false;
      }
    };
    const channel =
      typeof window.BroadcastChannel === 'function'
        ? new window.BroadcastChannel('praetor-inbox-' + userId)
        : undefined;
    session.current = { owner: userId, intents: new Map(), refresh, channel };
    const invalidate = () => {
      void refresh();
    };
    if (channel) channel.onmessage = invalidate;
    else window.addEventListener('focus', invalidate);
    const interval = setInterval(invalidate, 60000);
    invalidate();
    return () => {
      active = false;
      session.current = null;
      clearInterval(interval);
      channel?.close();
      window.removeEventListener('focus', invalidate);
    };
  }, [api, userId]);

  const change = useCallback(
    async (action: Action, id: string) => {
      const current = session.current;
      if (!current || current.owner !== userId) return;
      const target = action + ':' + id;
      const intent = current.intents.get(target) ?? {
        key: createBrowserUuid(),
        busy: false,
        started: Date.now(),
      };
      if (intent.busy) return;
      current.intents.set(target, intent);
      intent.busy = true;
      try {
        if (Date.now() - intent.started < receiptLifetime) {
          if (action === 'read') await api.markAsRead(id, intent.key, current.owner);
          else if (action === 'delete') await api.delete(id, intent.key, current.owner);
          else await api.markAllAsRead(intent.key, current.owner);
        }
        if (session.current !== current) return;
        // Invalidate without transmitting notification content. Reload all pages' count
        // even for a single delete since another tab may have already read that row.
        current.channel?.postMessage(null);
        if (await current.refresh()) current.intents.delete(target);
        else if (session.current === current) onFailure();
      } catch (error) {
        if (session.current !== current) return;
        const status = error instanceof ApiError ? error.status : 0;
        if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
          current.intents.delete(target);
        } else {
          // A lost response may still mean a committed write.
          current.channel?.postMessage(null);
        }
        // A distinct intent may have removed this item while the menu was open.
        const refreshed = await current.refresh();
        if (session.current === current && !(status === 404 && refreshed)) onFailure();
      } finally {
        intent.busy = false;
      }
    },
    [api, onFailure, userId],
  );

  return {
    ...(state && state.owner === userId ? state.inbox : empty),
    handleMarkNotificationAsRead: useCallback((id: string) => change('read', id), [change]),
    handleDeleteNotification: useCallback((id: string) => change('delete', id), [change]),
    handleMarkAllNotificationsAsRead: useCallback(() => change('read-all', ''), [change]),
  };
}
