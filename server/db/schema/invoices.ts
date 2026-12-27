import { sql } from 'drizzle-orm';
import {
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  varchar,
  uuid,
} from 'drizzle-orm/pg-core';
import type { PackageGroup } from '../../utils/packageGroup.ts';
import type { PricingSemanticsVersion } from '../../utils/pricing-semantics.ts';
import { clients } from './clients.ts';
import { products } from './products.ts';
import { sales } from './sales.ts';

// The `id` column is VARCHAR(100) - wider than typical entity IDs because it follows the
// `INV-{year}-{seq}` pattern.
export const invoices = pgTable(
  'invoices',
  {
    id: varchar('id', { length: 100 }).primaryKey(),
    linkedSaleId: varchar('linked_sale_id', { length: 100 }).references(() => sales.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    // RESTRICT (not CASCADE): deleting a client must not silently destroy invoices. The
    // delete route surfaces a 409 with a "client has financial documents" message when
    // dependent invoices exist; callers must explicitly clean those up first.
    clientId: varchar('client_id', { length: 50 })
      .notNull()
      .references(() => clients.id, { onDelete: 'restrict' }),
    clientName: varchar('client_name', { length: 255 }).notNull(),
    issueDate: date('issue_date', { mode: 'string' }).notNull(),
    dueDate: date('due_date', { mode: 'string' }).notNull(),
    status: varchar('status', { length: 20 }).notNull().default('draft'),
    subtotal: numeric('subtotal', { precision: 12, scale: 2 }).notNull().default('0'),
    taxTotal: numeric('tax_total', { precision: 12, scale: 2 }).notNull().default('0'),
    total: numeric('total', { precision: 12, scale: 2 }).notNull().default('0'),
    amountPaid: numeric('amount_paid', { precision: 12, scale: 2 }).notNull().default('0'),
    notes: text('notes'),
    createdAt: timestamp('created_at').default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp('updated_at').default(sql`CURRENT_TIMESTAMP`),
    instanceId: uuid('instance_id').defaultRandom(),
    writeVersion: uuid('write_version').defaultRandom(),
  },
  (table) => [
    index('idx_invoices_client_id').on(table.clientId),
    index('idx_invoices_status').on(table.status),
    index('idx_invoices_issue_date').on(table.issueDate),
    check(
      'invoices_status_check',
      sql`${table.status} IN ('draft', 'sent', 'paid', 'overdue', 'cancelled')`,
    ),
  ],
);

export const invoiceItems = pgTable(
  'invoice_items',
  {
    id: varchar('id', { length: 50 }).primaryKey(),
    invoiceId: varchar('invoice_id', { length: 100 })
      .notNull()
      .references(() => invoices.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    productId: varchar('product_id', { length: 50 }).references(() => products.id, {
      onDelete: 'set null',
    }),
    description: varchar('description', { length: 255 }).notNull(),
    unitOfMeasure: varchar('unit_of_measure', { length: 20 }).notNull().default('unit'),
    quantity: numeric('quantity', { precision: 10, scale: 2 }).notNull().default('1'),
    // Derived sale prices retain fractional cents through the customer document chain.
    unitPrice: numeric('unit_price').notNull().default('0'),
    discount: numeric('discount', { precision: 5, scale: 2 }).default('0'),
    taxRate: numeric('tax_rate', { precision: 5, scale: 2 }).notNull().default('0'),
    // Canonical whole months retained for API/data compatibility; defaults to a one-off item.
    durationMonths: integer('duration_months').notNull().default(1),
    // Unit shown beside the duration: pricing uses that displayed value and 'na' is neutral.
    durationUnit: text('duration_unit').notNull().default('months'),
    createdAt: timestamp('created_at').default(sql`CURRENT_TIMESTAMP`),
    pricingSemanticsVersion: integer('pricing_semantics_version')
      .$type<PricingSemanticsVersion>()
      .notNull()
      .default(1),
    position: integer('position').notNull().default(0),
    packageGroup: jsonb('package_group').$type<PackageGroup>(),
  },
  (table) => [
    index('idx_invoice_items_invoice_id').on(table.invoiceId),
    check('chk_invoice_items_unit_price_range', sql`abs(${table.unitPrice}) < 10000000000000`),
    check('chk_invoice_items_duration_months', sql`${table.durationMonths} >= 1`),
    check(
      'chk_invoice_items_duration_unit',
      sql`${table.durationUnit} IN ('months', 'years', 'na')`,
    ),
    check(
      'chk_invoice_items_pricing_semantics_version',
      sql`${table.pricingSemanticsVersion} IN (1, 2)`,
    ),
  ],
);
