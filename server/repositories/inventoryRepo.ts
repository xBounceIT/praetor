import { and, desc, eq, isNotNull, isNull, or, sql, type SQLWrapper } from 'drizzle-orm';
import { db, type DbExecutor, executeRows, runAtomically } from '../db/drizzle.ts';
import {
  type AssetScope,
  assetHistory,
  assetArchive,
  internalAssets as assets,
  internalSubscriptions as subscriptions,
  inventoryOptions as options,
  inventoryUserFlags as flags,
  inventoryFlagVersions as revisions,
} from '../db/schema/inventory.ts';
import type { UserVisibilityScope } from '../services/userVisibility.ts';
import { todayLocalDateOnly } from '../utils/date.ts';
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

type Page = { limit: number; offset: number };
type Search = Page & {
  id?: string;
  search?: string;
  expiry?: 'expired' | 'soon' | 'later' | 'none';
};
const matches = (search: string | undefined, ...columns: SQLWrapper[]) =>
  search
    ? or(...columns.map((col) => sql`strpos(lower(${col}), lower(${search})) > 0`))
    : undefined;
function expiryFilter(column: SQLWrapper, expiry: Search['expiry']) {
  if (!expiry) return undefined;
  const today = todayLocalDateOnly();
  switch (expiry) {
    case 'expired':
      return sql`${column} < ${today}::date`;
    case 'soon':
      return sql`${column} between ${today}::date and ${today}::date + 30`;
    case 'later':
      return sql`${column} > ${today}::date + 30`;
    case 'none':
      return sql`${column} IS NULL`;
  }
}

type AssetSearch = Search & {
  type?: string;
  placement?: AssetWrite['placement'];
  userId?: string;
  available?: boolean;
  recipientId?: string;
};
const assetFilters = (filter: AssetSearch, destination: SQLWrapper = assets.destination) =>
  and(
    filter.id ? eq(assets.id, filter.id) : undefined,
    filter.type ? eq(assets.type, filter.type) : undefined,
    filter.placement ? eq(assets.placement, filter.placement) : undefined,
    filter.userId ? eq(assets.userId, filter.userId) : undefined,
    filter.recipientId ? eq(assets.recipientId, filter.recipientId) : undefined,
    filter.available === undefined
      ? undefined
      : and(
          eq(assets.placement, 'personal'),
          filter.available ? isNull(assets.userId) : isNotNull(assets.userId),
        ),
    matches(filter.search, assets.code, assets.model, assets.brand, assets.serial, destination),
    expiryFilter(assets.warrantyUntil, filter.expiry),
  );

export async function canViewAsset(scope: Scope, id: string, tx: DbExecutor) {
  const [asset] = await tx
    .select({ id: assets.id })
    .from(assets)
    .where(and(eq(assets.id, id), visibleAsset(scope)));
  return !!asset;
}

export async function findAssets(
  scope: Scope,
  filter?: AssetSearch,
  register?: AssetScope,
  exec: DbExecutor = db,
) {
  const visible = and(
    visibleAsset(scope),
    register ? sql`(${assets.placement} = 'personal') = ${register === 'personal'}` : undefined,
  );
  // The unpaged directory already includes the full catalog.
  if (!filter) {
    const rows = await exec.select().from(assets).where(visible).orderBy(assets.code);
    return rows.map(withAmount);
  }
  const rows = await exec
    .select({ asset: assets, recipientName: options.name })
    .from(assets)
    .leftJoin(options, and(eq(options.id, assets.recipientId), eq(options.kind, 'recipient')))
    .where(
      and(visible, assetFilters(filter, sql`coalesce(${options.name}, ${assets.destination})`)),
    )
    .orderBy(assets.code)
    .limit(filter.limit)
    .offset(filter.offset);
  return rows.map(({ asset, recipientName }) => ({ ...withAmount(asset), recipientName }));
}

type DirectorySearch = Page & {
  scope?: AssetScope;
  search?: string;
  id?: string;
};
// A separate allowlist keeps purchases, free text, people, versions and past placements
// out of personal responses. Caller-supplied filters can only narrow the authenticated scope.
export function ownAssets(viewerId: string, filter: AssetSearch, exec: DbExecutor = db) {
  return exec
    .select({
      id: assets.id,
      code: assets.code,
      type: assets.type,
      typeName: options.name,
      brand: assets.brand,
      model: assets.model,
      serial: assets.serial,
      effectiveOn: assets.effectiveOn,
      warrantyUntil: assets.warrantyUntil,
    })
    .from(assets)
    .innerJoin(options, and(eq(options.id, assets.type), eq(options.kind, 'type')))
    .where(and(eq(assets.placement, 'personal'), eq(assets.userId, viewerId), assetFilters(filter)))
    .orderBy(assets.code)
    .limit(filter.limit)
    .offset(filter.offset);
}

export function ownFlags(viewerId: string, filter?: DirectorySearch, exec: DbExecutor = db) {
  const query = exec
    .select({ id: options.id, name: options.name, active: options.active })
    .from(flags)
    .innerJoin(options, and(eq(options.id, flags.flagId), eq(options.kind, 'flag')))
    .where(
      and(
        eq(flags.userId, viewerId),
        filter?.id ? eq(options.id, filter.id) : undefined,
        matches(filter?.search, options.name),
      ),
    )
    .orderBy(options.name, options.id);
  return filter ? query.limit(filter.limit).offset(filter.offset) : query;
}

type OptionSearch = DirectorySearch & { kind: OptionWrite['kind'] };

const optionFilter = (filter: OptionSearch) =>
  and(
    eq(options.kind, filter.kind),
    filter.scope ? eq(options.scope, filter.scope) : isNull(options.scope),
    filter.id ? eq(options.id, filter.id) : undefined,
    matches(filter.search?.trim(), options.name),
  );

export function listOptions(filter: OptionSearch, exec: DbExecutor = db) {
  return exec
    .select()
    .from(options)
    .where(optionFilter(filter))
    .orderBy(options.name, options.id)
    .limit(filter.limit)
    .offset(filter.offset);
}

export async function typePage(
  filter: Page & { scope: AssetScope; search?: string },
  exec: DbExecutor = db,
) {
  const types = { ...filter, kind: 'type' as const };
  const [items, total] = await Promise.all([
    listOptions(types, exec),
    exec.$count(options, optionFilter(types)),
  ]);
  return { items, total };
}

export function listPeople(scope: Scope, filter?: DirectorySearch, exec: DbExecutor = db) {
  return executeRows<{
    id: string;
    name: string;
    enabled: boolean;
    flagVersions: Record<string, number>;
    flagIds: string[];
  }>(
    exec,
    sql`
      SELECT u.id, u.name, (${eligible}) AS enabled,
        COALESCE((SELECT json_object_agg(v.flag_id,v.version) FROM inventory_flag_versions v WHERE v.user_id=u.id),'{}') AS "flagVersions",
        ARRAY(SELECT f.flag_id FROM inventory_user_flags f WHERE f.user_id=u.id ORDER BY f.flag_id) AS "flagIds"
      FROM users u WHERE u.id IN (${visibleUsers(scope)}) AND (
        (${eligible}) OR EXISTS (SELECT 1 FROM internal_assets a WHERE a.user_id=u.id)
      )
      ${filter?.id ? sql`AND u.id=${filter.id}` : sql``}
      ${filter?.search ? sql`AND ${matches(filter.search, sql`u.name`)}` : sql``}
      ORDER BY u.name, u.id
      ${filter ? sql`LIMIT ${filter.limit} OFFSET ${filter.offset}` : sql``}`,
  );
}

export async function listAssets(scope: Scope, register?: AssetScope, exec: DbExecutor = db) {
  const [rows, catalog, people] = await Promise.all([
    findAssets(scope, undefined, register, exec),
    exec
      .select()
      .from(options)
      .where(or(isNull(options.scope), register ? eq(options.scope, register) : undefined))
      .orderBy(options.name, options.id),
    listPeople(scope, undefined, exec),
  ]);
  return { assets: rows, catalog, people, fullVisibility: scope.canViewAllUsers };
}

export async function history(scope: Scope, assetId: string, page?: Page, exec: DbExecutor = db) {
  const query = exec
    .select({ event: assetHistory })
    .from(assetHistory)
    .innerJoin(assets, eq(assetHistory.assetId, assets.id))
    .where(and(eq(assets.id, assetId), visibleAsset(scope)))
    .orderBy(desc(assetHistory.version));
  const events = await (page ? query.limit(page.limit).offset(page.offset) : query);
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

type Movement = Pick<
  AssetWrite,
  'id' | 'version' | 'placement' | 'effectiveOn' | 'userId' | 'recipientId' | 'destination'
> & { placementOnly: true; type?: string };
export const saveAsset = (
  scope: Scope,
  input: AssetWrite | Movement,
  exec: DbExecutor = db,
): Promise<WriteResult> =>
  runAtomically(exec, async (tx) => {
    const { id, version } = input;
    const [current] = version
      ? await tx
          .select()
          .from(assets)
          .where(and(eq(assets.id, id), visibleAsset(scope)))
          .for('update')
      : [];
    if (version && !current) return 'missing';
    if (current && current.version !== version) return 'stale';
    let record: AssetWrite;
    if ('placementOnly' in input) {
      if (!current) return 'missing';
      const { placementOnly: _mode, ...move } = input;
      record = { ...current, ...move, type: input.type ?? current.type };
    } else record = input;
    const { id: _id, version: _version, ...values } = record;
    const personal = values.placement === 'personal';
    if (
      !current ||
      values.type !== current.type ||
      personal !== (current.placement === 'personal')
    ) {
      const [type] = await tx
        .select({ id: options.id })
        .from(options)
        .where(
          and(
            eq(options.id, values.type),
            eq(options.kind, 'type'),
            eq(options.scope, personal ? 'personal' : 'internal'),
            eq(options.active, true),
          ),
        )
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
  const { id, version, kind, name, active, scope } = input;
  if ((kind === 'type') !== (scope !== null) || (kind === 'type' && !version && !active))
    return 'ineligible';
  if (!version) {
    await exec.insert(options).values({ id, kind, name, active, scope });
    return 'saved';
  }
  const rows = await exec
    .update(options)
    .set({ name, active, version: version + 1 })
    .where(
      and(
        eq(options.id, id),
        eq(options.kind, kind),
        eq(options.version, version),
        scope ? eq(options.scope, scope) : isNull(options.scope),
        kind === 'type' && !active ? eq(options.active, false) : undefined,
      ),
    )
    .returning({ id: options.id });
  return rows.length ? 'saved' : 'stale';
}

// The restrictive FK checks every asset, including ones the editor cannot see,
// and also protects concurrent assignments. Never unlink an asset to delete its type.
export async function deleteType(
  id: string,
  scope: AssetScope,
  version: number,
  exec: DbExecutor = db,
) {
  const [deleted] = await exec
    .delete(options)
    .where(
      and(
        eq(options.id, id),
        eq(options.kind, 'type'),
        eq(options.scope, scope),
        eq(options.version, version),
      ),
    )
    .returning({ name: options.name });
  return deleted;
}

export async function flagAvailable(scope: Scope, userId: string, flagId: string, tx: DbExecutor) {
  if (!(await canAssign(scope, userId, tx))) return false;
  const [flag] = await tx
    .select({ id: options.id })
    .from(options)
    .where(and(eq(options.id, flagId), eq(options.kind, 'flag'), eq(options.active, true)))
    .for('share');
  return !!flag;
}

export async function setFlag(
  scope: Scope,
  userId: string,
  flagId: string,
  enabled: boolean,
  expected: number | undefined,
  tx: DbExecutor,
) {
  if (!(await flagAvailable(scope, userId, flagId, tx))) return 'ineligible';
  const pair = { userId, flagId };
  await tx.insert(revisions).values(pair).onConflictDoNothing();
  const match = and(eq(revisions.userId, userId), eq(revisions.flagId, flagId));
  const [row] = await tx.select().from(revisions).where(match).for('update');
  if (expected !== undefined && expected !== row.version) return 'stale';
  const changed = enabled
    ? await tx.insert(flags).values(pair).onConflictDoNothing().returning()
    : await tx
        .delete(flags)
        .where(and(eq(flags.flagId, flagId), eq(flags.userId, userId)))
        .returning();
  if (!changed.length) return 'unchanged';
  await tx
    .update(revisions)
    .set({ version: row.version + 1 })
    .where(match);
  return 'saved';
}

export async function listSubscriptions(
  filter?: Search & {
    active?: boolean;
    type?: SubscriptionWrite['type'];
    billingFrequency?: SubscriptionWrite['billingFrequency'];
  },
  exec: DbExecutor = db,
) {
  const query = exec
    .select()
    .from(subscriptions)
    .where(
      and(
        filter?.id ? eq(subscriptions.id, filter.id) : undefined,
        filter?.type ? eq(subscriptions.type, filter.type) : undefined,
        filter?.billingFrequency
          ? eq(subscriptions.billingFrequency, filter.billingFrequency)
          : undefined,
        filter?.active !== undefined ? eq(subscriptions.active, filter.active) : undefined,
        matches(filter?.search, subscriptions.product, subscriptions.supplier),
        expiryFilter(subscriptions.expiresOn, filter?.expiry),
      ),
    )
    .orderBy(subscriptions.expiresOn, subscriptions.product, subscriptions.id);
  const rows = await (filter ? query.limit(filter.limit).offset(filter.offset) : query);
  return rows.map(withAmount);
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

export async function importArchive(
  rows: (typeof assetArchive.$inferInsert)[],
  exec: DbExecutor = db,
) {
  // Match idx_asset_archive_event in the database collation. For equal events
  // keep the first submitted spelling, regardless of other batches' ordering.
  const inserted = await executeRows(
    exec,
    sql`
      INSERT INTO asset_archive(id,batch_id,actor_id,code,employee,effective_on,returned_on)
      SELECT id,"batchId","actorId",code,employee,"effectiveOn","returnedOn"
      FROM jsonb_to_recordset(${JSON.stringify(rows.map((row, ordinal) => ({ ...row, ordinal })))}::jsonb)
        AS r(id text,"batchId" text,"actorId" text,code text,employee text,"effectiveOn" date,"returnedOn" date,ordinal int)
      ORDER BY lower(trim(code)),lower(trim(coalesce(employee,''))),
        coalesce("effectiveOn",'-infinity'::date),coalesce("returnedOn",'-infinity'::date),ordinal
      ON CONFLICT DO NOTHING RETURNING id`,
  );
  return { inserted: inserted.length, duplicates: rows.length - inserted.length };
}

export function listArchive(
  { limit, offset, search }: Page & { search?: string },
  exec: DbExecutor = db,
) {
  const { id, code, employee, effectiveOn, returnedOn, recordedAt } = assetArchive;
  return exec
    .select({ id, code, employee, effectiveOn, returnedOn, recordedAt })
    .from(assetArchive)
    .where(matches(search, code, employee))
    .orderBy(desc(recordedAt), desc(id))
    .limit(limit)
    .offset(offset);
}

export function countBatch(id: string, tx: DbExecutor) {
  return tx.$count(assetArchive, eq(assetArchive.batchId, id));
}
