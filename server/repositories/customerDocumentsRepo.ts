import { sql } from 'drizzle-orm';
import { type DbExecutor, executeRows } from '../db/drizzle.ts';
import { invoices, sales } from '../db/schema/index.ts';

export type CustomerDocument = 'invoices' | 'sales';

// Before the first update, each pre-migration row has a stable virtual stamp.
// The trigger materializes the same instance even when that update renames it.
export async function lockDocument(kind: CustomerDocument, id: string, tx: DbExecutor) {
  const table = kind === 'sales' ? sales : invoices;
  const [row] = await executeRows<{ version: string }>(
    tx,
    sql`
    SELECT coalesce(write_version,instance_id,md5(${kind}::text || ':' || id)::uuid)::text AS version
    FROM ${table} WHERE id = ${id} FOR UPDATE`,
  );
  return row?.version;
}
