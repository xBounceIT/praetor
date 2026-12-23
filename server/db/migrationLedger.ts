import { join } from 'node:path';
import { type MigrationMeta, readMigrationFiles } from 'drizzle-orm/migrator';

export const migrationsFolder = join(import.meta.dirname, 'initial');

export const readMigrations = (dir = migrationsFolder) => {
  const migrations = readMigrationFiles({ migrationsFolder: dir });
  if (!migrations.length) throw new Error('Missing Praetor database baseline');
  return migrations;
};

// Both startup and db:ready must reject another release's ledger even if the row count matches.
// Count repeated hashes separately and allow later migrations with out-of-order timestamps.
export const getPendingMigrations = (
  migrations: readonly MigrationMeta[],
  applied: readonly { hash: string }[],
) => {
  const remaining = new Map<string, number>();
  for (const { hash } of applied) remaining.set(hash, (remaining.get(hash) ?? 0) + 1);

  const pending = migrations.filter(({ hash }) => {
    const count = remaining.get(hash);
    if (!count) return true;
    if (count === 1) remaining.delete(hash);
    else remaining.set(hash, count - 1);
    return false;
  });

  if (remaining.size) {
    throw new Error(
      'Drizzle migration ledger contains applied migration hashes that do not match the current migration files. Check the database target and deployed version. Keep the existing ledger and restore the matching image or apply a compatible upgrade.',
    );
  }
  if (applied.length && applied[0].hash !== migrations[0].hash) {
    throw new Error('The first ledger entry must match the Praetor database baseline');
  }
  return pending;
};
