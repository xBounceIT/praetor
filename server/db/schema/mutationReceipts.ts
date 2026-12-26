import { index, pgTable, primaryKey, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { users } from './users.ts';

export const mutationReceipts = pgTable(
  'mutation_receipts',
  {
    userId: varchar('user_id', { length: 50 })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    key: uuid('key').notNull(),
    fingerprint: varchar('fingerprint', { length: 64 }).notNull(),
    resourceId: varchar('resource_id', { length: 255 }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.key] }),
    index('idx_mutation_receipts_expiry').on(t.expiresAt),
  ],
);
