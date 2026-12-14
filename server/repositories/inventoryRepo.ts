import { and, desc, eq, isNull, or, sql } from 'drizzle-orm';
import { db, type DbExecutor, executeRows, runAtomically } from '../db/drizzle.ts';
import {
  assetHistory,
  internalAssets as assets,
  internalSubscriptions as subscriptions,
  inventoryOptions as options,
  inventoryUserFlags as flags,
} from '../db/schema/inventory.ts';
import type { UserVisibilityScope } from '../services/userVisibility.ts';
import { parseNullableDbNumber } from '../utils/parse.ts';
import { managerVisibilitySql } from './usersRepo.ts';

export type Scope = UserVisibilityScope & { viewerId: string };
export type AssetWrite = Write<typeof assets.$inferSelect>;
export type SubscriptionWrite = Write<typeof subscriptions.$inferSelect>;
export type OptionWrite = Write<typeof options.$inferSelect>;
export type WriteResult = 'missing' | 'stale' | 'ineligible' | 'saved';
type Write<T> = Omit<T, 'version'> & { version?: number };

// Share the directory's work-unit and top-manager rules without fetching HR fields or email.
const visibleUsers = (scope: Scope) => sql`SELECT DISTINCT u.id FROM users u
  ${scope.canViewAllUsers ? sql`` : managerVisibilitySql(scope.viewerId, scope)}`;
const visibleAsset = (scope: Scope) =>
  or(isNull(assets.userId), sql`${assets.userId} IN (${visibleUsers(scope)})`);

const eligible = sql`u.employee_type = 'app_user' AND NOT coalesce(u.is_disabled,false)
  AND EXISTS (SELECT 1 FROM auth_user au WHERE au.id = u.id AND NOT coalesce(au.banned,false))`;

const canAssign = async (scope: Scope, userId: string, exec: DbExecutor) =>
  (
    await executeRows(
      exec,
      sql`SELECT u.id FROM users u WHERE u.id = ${userId} AND u.id IN (${visibleUsers(scope)}) AND ${eligible} FOR SHARE`,
    )
  ).length > 0;

const withAmount = <T extends { amount: string | null }>(row: T) => ({
  ...row,
  amount: parseNullableDbNumber(row.amount),
});

export async function listAssets(scope: Scope, exec: DbExecutor = db) {
  const [rows, catalog, people] = await Promise.all([
    exec.select().from(assets).where(visibleAsset(scope)).orderBy(assets.code),
    exec.select().from(options).orderBy(options.name),
    executeRows<{ id: string; name: string; enabled: boolean; flagIds: string[] }>(
      exec,
      sql`
      SELECT u.id, u.name, (${eligible}) AS enabled,
        ARRAY(SELECT f.flag_id FROM inventory_user_flags f WHERE f.user_id=u.id) AS "flagIds"
      FROM users u WHERE u.id IN (${visibleUsers(scope)}) AND (
        (${eligible}) OR EXISTS (SELECT 1 FROM internal_assets a WHERE a.user_id=u.id)
      ) ORDER BY u.name, u.id`,
    ),
  ]);
  return { assets: rows.map(withAmount), catalog, people };
}

export async function history(scope: Scope, assetId: string, exec: DbExecutor = db) {
  const events = await exec
    .select({ event: assetHistory })
    .from(assetHistory)
    .innerJoin(assets, eq(assetHistory.assetId, assets.id))
    .where(and(eq(assets.id, assetId), visibleAsset(scope)))
    .orderBy(desc(assetHistory.version));
  if (!events.length) return null;
  const ids = new Set(
    events.flatMap(({ event }) => [event.userId, event.actorId]).filter((id) => id !== null),
  );
  const people = await executeRows<{ id: string; name: string }>(
    exec,
    sql`
    SELECT id,name FROM users WHERE id=ANY(${sql.param([...ids])}::text[]) AND id IN (${visibleUsers(scope)})`,
  );
  const names = new Map(people.map((p) => [p.id, p.name]));
  // Do not expose even the IDs of former assignees or editors outside the viewer's scope.
  return events.map(({ event: e }) => ({
    version: e.version,
    effectiveOn: e.effectiveOn,
    recordedAt: e.recordedAt.toISOString(),
    placement: e.placement,
    destination: e.destination,
    assigned: e.userId !== null,
    userName: e.userId ? (names.get(e.userId) ?? null) : null,
    actorName: e.actorId ? (names.get(e.actorId) ?? null) : null,
    automatic: e.actorId === null,
  }));
}

export const saveAsset = (
  scope: Scope,
  input: AssetWrite,
  exec: DbExecutor = db,
): Promise<WriteResult> =>
  runAtomically(exec, async (tx) => {
    const { id, version, ...values } = input;
    const [current] = version
      ? await tx
          .select()
          .from(assets)
          .where(and(eq(assets.id, id), visibleAsset(scope)))
          .for('update')
      : [];
    if (version && !current) return 'missing';
    if (current && current.version !== version) return 'stale';
    if (values.type !== current?.type) {
      const [type] = await tx
        .select({ id: options.id })
        .from(options)
        .where(and(eq(options.id, values.type), eq(options.kind, 'type'), eq(options.active, true)))
        .for('share');
      if (!type) return 'ineligible';
    }
    if (
      values.userId &&
      values.userId !== current?.userId &&
      !(await canAssign(scope, values.userId, tx))
    )
      return 'ineligible';
    // Freeze the transfer label. Saving unrelated fields must not refresh an old snapshot.
    if (values.recipientId) {
      if (values.recipientId === current?.recipientId) values.destination = current.destination;
      else {
        const [recipient] = await tx
          .select()
          .from(options)
          .where(
            and(
              eq(options.id, values.recipientId),
              eq(options.kind, 'recipient'),
              eq(options.active, true),
            ),
          )
          .for('share');
        if (!recipient) return 'ineligible';
        values.destination = recipient.name;
      }
    }
    await tx.execute(sql`SELECT set_config('praetor.inventory_actor',${scope.viewerId},true)`);
    if (current)
      await tx
        .update(assets)
        .set({ ...values, version: current.version + 1 })
        .where(eq(assets.id, id));
    else await tx.insert(assets).values({ ...values, id });
    return 'saved';
  });

export async function saveOption(input: OptionWrite, exec: DbExecutor = db): Promise<WriteResult> {
  const { id, version, kind, name, active } = input;
  if (!version) {
    await exec.insert(options).values({ id, kind, name, active });
    return 'saved';
  }
  const rows = await exec
    .update(options)
    .set({ name, active, version: version + 1 })
    .where(and(eq(options.id, id), eq(options.kind, kind), eq(options.version, version)))
    .returning({ id: options.id });
  return rows.length ? 'saved' : 'stale';
}

export const setFlag = (
  scope: Scope,
  userId: string,
  flagId: string,
  enabled: boolean,
  exec: DbExecutor = db,
) =>
  runAtomically(exec, async (tx) => {
    if (!(await canAssign(scope, userId, tx))) return 'ineligible';
    const [flag] = await tx
      .select()
      .from(options)
      .where(and(eq(options.id, flagId), eq(options.kind, 'flag'), eq(options.active, true)))
      .for('share');
    if (!flag) return 'ineligible';
    if (enabled) await tx.insert(flags).values({ userId, flagId }).onConflictDoNothing();
    else await tx.delete(flags).where(and(eq(flags.flagId, flagId), eq(flags.userId, userId)));
    return 'saved';
  });

export async function listSubscriptions(exec: DbExecutor = db) {
  return (
    await exec.select().from(subscriptions).orderBy(subscriptions.expiresOn, subscriptions.product)
  ).map(withAmount);
}

export async function saveSubscription(
  input: SubscriptionWrite,
  exec: DbExecutor = db,
): Promise<WriteResult> {
  const { id, version, ...values } = input;
  if (!version) {
    await exec.insert(subscriptions).values({ ...values, id });
    return 'saved';
  }
  const rows = await exec
    .update(subscriptions)
    .set({ ...values, version: version + 1 })
    .where(and(eq(subscriptions.id, id), eq(subscriptions.version, version)))
    .returning({ id: subscriptions.id });
  return rows.length ? 'saved' : 'stale';
}
