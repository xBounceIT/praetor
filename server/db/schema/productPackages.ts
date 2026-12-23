import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  numeric,
  pgTable,
  primaryKey,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/pg-core';
import { PACKAGE_CODE_MAX_LENGTH, PACKAGE_NOTES_MAX_LENGTH } from '../../utils/packageGroup.ts';
import { products } from './products.ts';

export const productPackages = pgTable(
  'product_packages',
  {
    id: varchar('id', { length: 50 }).primaryKey(),
    name: varchar('name', { length: 150 }).notNull(),
    packageCode: varchar('package_code', { length: PACKAGE_CODE_MAX_LENGTH }),
    notes: varchar('notes', { length: PACKAGE_NOTES_MAX_LENGTH }),
  },
  (table) => [
    uniqueIndex('idx_product_packages_name').on(sql`lower(${table.name})`),
    uniqueIndex('idx_product_packages_code').on(table.packageCode),
  ],
);

export const productPackageItems = pgTable(
  'product_package_items',
  {
    packageId: varchar('package_id', { length: 50 })
      .notNull()
      .references(() => productPackages.id, { onDelete: 'cascade' }),
    productId: varchar('product_id', { length: 50 })
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    quantity: numeric('quantity', { precision: 10, scale: 2 }).notNull(),
    position: integer('position').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.packageId, table.productId] }),
    index('idx_product_package_items_product').on(table.productId),
    check('chk_product_package_quantity', sql`${table.quantity}>0`),
  ],
);
