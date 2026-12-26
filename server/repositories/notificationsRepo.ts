import { and, count, desc, eq } from 'drizzle-orm';
import { type DbExecutor, db, withDbTransaction } from '../db/drizzle.ts';
import { notifications } from '../db/schema/notifications.ts';
import { generatePrefixedId } from '../utils/order-ids.ts';

// Matches the predicate of the partial index `idx_notifications_user_unread`
// (`WHERE is_read = false`) so countUnreadForUser / markAllReadForUser can
// use it instead of a sequential scan. `is_read` is NOT NULL since migration
// 0050, so `= false` cannot miss legacy NULL rows.
const isUnread = eq(notifications.isRead, false);

export type Notification = {
  id: string;
  userId: string;
  type: string;
  title: string;
  message: string;
  data: Record<string, unknown> | null;
  isRead: boolean;
  createdAt: number;
};

export type NewNotificationForUsers = {
  type: string;
  title: string;
  message?: string | null;
  data?: Record<string, unknown> | null;
};

export const TIP_NOTIFICATION_TYPE = 'tip';
export const RIL_PREFERENCES_TIP_ID = 'ril_preferences';

export const rilPreferencesTipNotificationId = (userId: string): string => `tip-ril-${userId}`;

const RIL_PREFERENCES_TIP_TITLE = 'Set up your RIL travel preferences';
const RIL_PREFERENCES_TIP_MESSAGE =
  'Choose the default travel value for each weekday so your RIL is pre-filled correctly.';

const mapRow = (row: typeof notifications.$inferSelect): Notification => ({
  id: row.id,
  userId: row.userId,
  type: row.type,
  title: row.title,
  message: row.message ?? '',
  data: row.data,
  isRead: row.isRead,
  // `created_at` is nullable in the schema but has
  // DEFAULT CURRENT_TIMESTAMP, so the runtime invariant is that it always has a value;
  // `?? 0` is a TS-strict appeasement for the unreachable branch.
  createdAt: row.createdAt?.getTime() ?? 0,
});

export const listForUser = async (
  userId: string,
  exec: DbExecutor = db,
): Promise<Notification[]> => {
  const rows = await exec
    .select()
    .from(notifications)
    .where(eq(notifications.userId, userId))
    .orderBy(desc(notifications.createdAt), desc(notifications.id))
    .limit(50);
  return rows.map(mapRow);
};

export const countUnreadForUser = async (
  userId: string,
  exec: DbExecutor = db,
): Promise<number> => {
  const [result] = await exec
    .select({ value: count() })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isUnread));
  return result?.value ?? 0;
};

// The badge covers the entire inbox, including unread rows outside the first page.
export const inboxForUser = (userId: string) =>
  withDbTransaction(
    async (tx) => ({
      notifications: await listForUser(userId, tx),
      unreadCount: await countUnreadForUser(userId, tx),
    }),
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  );

export const markReadForUser = async (
  id: string,
  userId: string,
  exec: DbExecutor = db,
): Promise<boolean> => {
  const owned = and(eq(notifications.id, id), eq(notifications.userId, userId));
  const result = await exec.update(notifications).set({ isRead: true }).where(and(owned, isUnread));
  if (result.rowCount) return true;
  // A second reader succeeds without rewriting a row that is already read.
  const [existing] = await exec
    .select({ id: notifications.id })
    .from(notifications)
    .where(and(owned, eq(notifications.isRead, true)));
  return !!existing;
};

export const markAllReadForUser = async (userId: string, exec: DbExecutor = db): Promise<void> => {
  await exec
    .update(notifications)
    .set({ isRead: true })
    .where(and(eq(notifications.userId, userId), isUnread));
};

export const deleteForUser = async (
  id: string,
  userId: string,
  exec: DbExecutor = db,
): Promise<boolean> => {
  const result = await exec
    .delete(notifications)
    .where(and(eq(notifications.id, id), eq(notifications.userId, userId)));
  return (result.rowCount ?? 0) > 0;
};

export const createForUsers = async (
  userIds: string[],
  notification: NewNotificationForUsers,
  exec: DbExecutor = db,
): Promise<number> => {
  const uniqueUserIds = Array.from(
    userIds.reduce((ids, userId) => {
      const trimmed = userId.trim();
      if (trimmed) ids.add(trimmed);
      return ids;
    }, new Set<string>()),
  );
  if (uniqueUserIds.length === 0) return 0;

  await exec.insert(notifications).values(
    uniqueUserIds.map((userId) => ({
      id: generatePrefixedId('n'),
      userId,
      type: notification.type,
      title: notification.title,
      message: notification.message ?? null,
      data: notification.data ?? null,
      isRead: false,
    })),
  );
  return uniqueUserIds.length;
};

export const createRilPreferencesTip = async (
  userId: string,
  exec: DbExecutor = db,
): Promise<void> => {
  await exec
    .insert(notifications)
    .values({
      id: rilPreferencesTipNotificationId(userId),
      userId,
      type: TIP_NOTIFICATION_TYPE,
      title: RIL_PREFERENCES_TIP_TITLE,
      message: RIL_PREFERENCES_TIP_MESSAGE,
      data: {
        tipId: RIL_PREFERENCES_TIP_ID,
        destination: 'settings/ril',
      },
      isRead: false,
    })
    .onConflictDoNothing({ target: notifications.id });
};
