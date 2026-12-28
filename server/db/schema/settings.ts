import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  timestamp,
  varchar,
} from 'drizzle-orm/pg-core';
import { users } from './users.ts';

// Default RIL "Trasferta" (location) value to pre-fill per weekday, keyed by lowercase English
// weekday name ('monday'..'friday'). Sparse: only carries weekdays the user configured.
export type StoredRilWeekdayTransferDefaults = Record<string, string>;

export const DENSITIES = ['auto', 'standard', 'compact'] as const;
export type Density = (typeof DENSITIES)[number];

export const TABLE_PAGE_SIZES = [5, 10, 20, 50] as const;
export type TablePageSize = (typeof TABLE_PAGE_SIZES)[number];

// Per-user app preferences.
export const settings = pgTable(
  'settings',
  {
    id: serial('id').primaryKey(),
    userId: varchar('user_id', { length: 50 })
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: 'cascade' }),
    fullName: varchar('full_name', { length: 255 }),
    email: varchar('email', { length: 255 }),
    language: varchar('language', { length: 10 })
      .$type<'en' | 'it' | 'auto'>()
      .notNull()
      .default('auto'),
    dailyGoal: numeric('daily_goal', { precision: 4, scale: 2 }).default('8.00'),
    startOfWeek: varchar('start_of_week', { length: 10 })
      .$type<'Monday' | 'Sunday'>()
      .default('Monday'),
    compactView: boolean('compact_view').default(false),
    treatSaturdayAsHoliday: boolean('treat_saturday_as_holiday').default(true),
    rilWeekdayTransferDefaults: jsonb('ril_weekday_transfer_defaults')
      .$type<StoredRilWeekdayTransferDefaults>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    updatedAt: timestamp('updated_at').default(sql`CURRENT_TIMESTAMP`),
    // compact_view belongs to the retired toggle. Its old values must not force a manual override.
    density: varchar('density', { length: 8 }).$type<Density>().notNull().default('auto'),
    defaultTableRowsPerPage: integer('default_table_rows_per_page').$type<TablePageSize>(),
  },
  (table) => [
    check('settings_density_check', sql`${table.density} IN ('auto', 'standard', 'compact')`),
    check('settings_language_check', sql`${table.language} IN ('en', 'it', 'auto')`),
    check('settings_start_of_week_check', sql`${table.startOfWeek} IN ('Monday', 'Sunday')`),
    check(
      'settings_ril_weekday_transfer_defaults_object_check',
      sql`jsonb_typeof(${table.rilWeekdayTransferDefaults}) = 'object'`,
    ),
    check(
      'settings_default_table_rows_per_page_check',
      sql`${table.defaultTableRowsPerPage} IN (${sql
        .join(
          TABLE_PAGE_SIZES.map((size) => sql`${size}`),
          sql`, `,
        )
        .inlineParams()})`,
    ),
  ],
);
