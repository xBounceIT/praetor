import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';

const tables = ['roles', 'users', 'clients', 'projects', 'time_entries', 'audit_logs'] as const;

// Concurrent index DDL cannot run in a transaction or on temporary tables.
// Clone only the table shape into a private schema instead of rewriting public indexes.
export async function createTimeEntryMigrationSchema(client: PoolClient): Promise<string> {
  const schema = `praetor_migration_${randomUUID().replaceAll('-', '')}`;
  await client.query(`CREATE SCHEMA "${schema}"`);
  try {
    for (const table of tables) {
      await client.query(
        `CREATE TABLE "${schema}"."${table}" (LIKE public."${table}" INCLUDING ALL)`,
      );
    }
    await client.query(`SET search_path TO "${schema}"`);
    return schema;
  } catch (error) {
    await dropTimeEntryMigrationSchema(client, schema);
    throw error;
  }
}

export async function dropTimeEntryMigrationSchema(client: PoolClient, schema: string) {
  await client.query('RESET search_path');
  await client.query(`DROP SCHEMA "${schema}" CASCADE`);
}
