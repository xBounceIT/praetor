import { and, eq, gt, sql } from 'drizzle-orm';
import type { DbExecutor } from '../db/drizzle.ts';
import { mutationReceipts as receipts } from '../db/schema/mutationReceipts.ts';

// READ COMMITTED gives the SELECT a fresh snapshot after a concurrent owner commits.
// Hash collisions only serialize unrelated requests. Identity always uses the full PK.
export async function lockReceipt(tx: DbExecutor, userId: string, key: string) {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${JSON.stringify([userId, key])}, 0))`,
  );
  const [receipt] = await tx
    .select()
    .from(receipts)
    .where(
      and(
        eq(receipts.userId, userId),
        eq(receipts.key, key),
        gt(receipts.expiresAt, sql`clock_timestamp()`),
      ),
    )
    .for('update');
  return receipt;
}

export async function recordReceipt(
  tx: DbExecutor,
  userId: string,
  key: string,
  fingerprint: string,
  resourceId: string | null,
) {
  const values = {
    fingerprint,
    resourceId,
    expiresAt: sql`clock_timestamp() + interval '24 hours'`,
  };
  await tx
    .insert(receipts)
    .values({ userId, key, ...values })
    .onConflictDoUpdate({
      target: [receipts.userId, receipts.key],
      set: values,
    });
  // Bound maintenance work per new receipt, including after a long idle period.
  await tx.execute(sql`DELETE FROM mutation_receipts WHERE (user_id,key) IN (
    SELECT user_id,key FROM mutation_receipts WHERE expires_at <= now()
    ORDER BY expires_at LIMIT 32 FOR UPDATE SKIP LOCKED
  )`);
}
