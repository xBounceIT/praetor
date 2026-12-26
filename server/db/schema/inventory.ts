import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  primaryKey,
  timestamp,
  numeric,
  pgTable,
  text,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/pg-core';
import type { ResaleBillingFrequency } from './resales.ts';
import { users } from './users.ts';

export const LICENSE_TYPES = ['perpetual', 'term', 'ongoing'] as const;

export const ASSET_SCOPES = ['personal', 'internal'] as const;
export type AssetScope = (typeof ASSET_SCOPES)[number];
export const PLACEMENTS = ['personal', 'internal', 'transferred'] as const;
export const inventoryOptions = pgTable(
  'inventory_options',
  {
    id: varchar('id', { length: 50 }).primaryKey(),
    kind: varchar('kind', { length: 20 }).$type<'flag' | 'recipient' | 'type'>().notNull(),
    scope: varchar('scope', { length: 20 }).$type<AssetScope>(),
    name: varchar('name', { length: 100 }).notNull(),
    active: boolean('active').notNull().default(true),
    version: integer('version').notNull().default(1),
  },
  (t) => [
    check('option_kind', sql`${t.kind} IN ('flag','recipient','type')`),
    check(
      'option_scope',
      sql`(${t.kind} = 'type' AND ${t.scope} IS NOT NULL AND ${t.scope} IN ('personal','internal')) OR (${t.kind} <> 'type' AND ${t.scope} IS NULL)`,
    ),
    uniqueIndex('idx_inventory_options_name').on(
      t.kind,
      sql`(coalesce(${t.scope}, ''))`,
      sql`lower(trim(${t.name}))`,
    ),
  ],
);

export const inventoryUserFlags = pgTable(
  'inventory_user_flags',
  {
    userId: varchar('user_id', { length: 50 })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    flagId: varchar('flag_id', { length: 50 })
      .notNull()
      .references(() => inventoryOptions.id, { onDelete: 'restrict' }),
  },
  (t) => [primaryKey({ columns: [t.userId, t.flagId] })],
);

const placementColumns = () => ({
  placement: varchar('placement', { length: 20 }).$type<(typeof PLACEMENTS)[number]>().notNull(),
  recipientId: varchar('recipient_id', { length: 50 }).references(() => inventoryOptions.id, {
    onDelete: 'restrict',
  }),
  destination: varchar('destination', { length: 255 }),
  effectiveOn: date('effective_on', { mode: 'string' }).notNull(),
});

const purchaseColumns = () => ({
  id: varchar('id', { length: 50 }).primaryKey(),
  version: integer('version').notNull().default(1),
  supplier: varchar('supplier', { length: 255 }),
  purchasedOn: date('purchased_on', { mode: 'string' }),
  invoiceNumber: varchar('invoice_number', { length: 100 }),
  amount: numeric('amount', { precision: 15, scale: 2 }),
  notes: text('notes'),
});

export const internalAssets = pgTable(
  'internal_assets',
  {
    ...purchaseColumns(),
    ...placementColumns(),
    userId: varchar('user_id', { length: 50 }).references(() => users.id, { onDelete: 'set null' }),
    code: varchar('code', { length: 100 }).notNull(),
    type: varchar('type', { length: 50 })
      .notNull()
      .references(() => inventoryOptions.id, { onDelete: 'restrict' }),
    brand: varchar('brand', { length: 100 }),
    model: varchar('model', { length: 255 }),
    serial: varchar('serial', { length: 255 }),
    equipment: text('equipment'),
    hasOsLicense: boolean('has_os_license'),
    hasOfficeLicense: boolean('has_office_license'),
    warrantyUntil: date('warranty_until', { mode: 'string' }),
  },
  (t) => [
    uniqueIndex('idx_internal_assets_code').on(sql`lower(trim(${t.code}))`),
    index('idx_internal_assets_type').on(t.type),
    index('idx_internal_assets_user').on(t.userId),
    check(
      'asset_placement',
      sql`
    (${t.placement} = 'personal' AND ${t.destination} IS NULL AND ${t.recipientId} IS NULL)
    OR (${t.placement} = 'internal' AND ${t.userId} IS NULL AND ${t.recipientId} IS NULL)
    OR (${t.placement} = 'transferred' AND ${t.userId} IS NULL AND ${t.recipientId} IS NOT NULL AND ${t.destination} IS NOT NULL)
  `,
    ),
    check('asset_amount', sql`${t.amount} >= 0`),
  ],
);

// Preserve references after account deletion. Resolve names under the reader's current visibility scope.
export const assetHistory = pgTable(
  'asset_history',
  {
    assetId: varchar('asset_id', { length: 50 })
      .notNull()
      .references(() => internalAssets.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    ...placementColumns(),
    userId: varchar('user_id', { length: 50 }),
    actorId: varchar('actor_id', { length: 50 }),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.assetId, t.version] })],
);

export const internalSubscriptions = pgTable(
  'internal_subscriptions',
  {
    ...purchaseColumns(),
    active: boolean('active').notNull().default(true),
    product: varchar('product', { length: 255 }).notNull(),
    supplier: varchar('supplier', { length: 255 }).notNull(),
    type: varchar('type', { length: 20 }).$type<(typeof LICENSE_TYPES)[number]>().notNull(),
    expiresOn: date('expires_on', { mode: 'string' }),
    billingFrequency: varchar('billing_frequency', { length: 20 })
      .$type<ResaleBillingFrequency>()
      .notNull(),
  },
  (t) => [
    check('license_amount', sql`${t.amount} >= 0`),
    check(
      'license_frequency',
      sql`${t.billingFrequency} IN ('one_time','monthly','quarterly','annual')`,
    ),
    check(
      'license_term',
      sql`(${t.type} = 'perpetual' AND ${t.expiresOn} IS NULL AND ${t.billingFrequency} = 'one_time') OR ((${t.type} = 'term' AND ${t.expiresOn} IS NOT NULL OR ${t.type} = 'ongoing') AND (${t.purchasedOn} IS NULL OR ${t.expiresOn} IS NULL OR ${t.purchasedOn} <= ${t.expiresOn}))`,
    ),
  ],
);

// Documentary snapshots, deliberately independent of current assets and login accounts.
export const assetArchive = pgTable(
  'asset_archive',
  {
    id: varchar('id', { length: 50 }).primaryKey(),
    batchId: varchar('batch_id', { length: 50 }).notNull(),
    actorId: varchar('actor_id', { length: 50 }).notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
    code: varchar('code', { length: 100 }).notNull(),
    employee: varchar('employee', { length: 255 }),
    effectiveOn: date('effective_on', { mode: 'string' }),
    returnedOn: date('returned_on', { mode: 'string' }),
  },
  (t) => [
    check('archive_period', sql`${t.returnedOn} >= ${t.effectiveOn}`),
    uniqueIndex('idx_asset_archive_event').on(
      sql`lower(trim(${t.code}))`,
      sql`lower(trim(coalesce(${t.employee}, '')))`,
      sql`(coalesce(${t.effectiveOn}, '-infinity'::date))`,
      sql`(coalesce(${t.returnedOn}, '-infinity'::date))`,
    ),
    index('idx_asset_archive_recorded').on(t.recordedAt, t.id),
  ],
);

// A removed assignment still needs a revision so stale forms cannot restore it.
export const inventoryFlagVersions = pgTable(
  'inventory_flag_versions',
  {
    userId: varchar('user_id', { length: 50 })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    flagId: varchar('flag_id', { length: 50 })
      .notNull()
      .references(() => inventoryOptions.id, { onDelete: 'cascade' }),
    version: integer('version').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.userId, t.flagId] })],
);
