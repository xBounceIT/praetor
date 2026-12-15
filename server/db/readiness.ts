import { getTableName, sql } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import { type DbExecutor, db, executeRows, schema } from './drizzle.ts';
import { getPendingMigrations, readMigrations } from './migrationLedger.ts';

export type DbReadinessProbe = {
  name: string;
  run: (exec: DbExecutor) => Promise<unknown>;
};

export type DbReadinessResult = {
  appliedMigrations: number;
  expectedMigrations: number;
  probedTables: string[];
};

type VerifyDbReadinessOptions = {
  exec?: DbExecutor;
  migrationsDir?: string;
  probes?: readonly DbReadinessProbe[];
};

const schemaReadinessTables = (Object.values(schema) as unknown[])
  .filter((value): value is PgTable => value instanceof PgTable)
  .map((table) => [getTableName(table), table] as const)
  .sort(([left], [right]) => left.localeCompare(right));

export const schemaReadinessProbes = schemaReadinessTables.map(
  ([name, table]): DbReadinessProbe => ({
    name,
    run: (exec) => exec.select().from(table).limit(0),
  }),
);

export const verifyDbReadiness = async (
  options: VerifyDbReadinessOptions = {},
): Promise<DbReadinessResult> => {
  const exec = options.exec ?? db;
  const migrations = readMigrations(options.migrationsDir);
  const expectedMigrations = migrations.length;
  const probes = options.probes ?? schemaReadinessProbes;

  await executeRows(exec, sql`SELECT 1 AS ok`);

  const migrationRows = await executeRows<{ hash: string }>(
    exec,
    sql`SELECT hash FROM drizzle.__drizzle_migrations ORDER BY id`,
  );
  const appliedMigrations = migrationRows.length;
  if (getPendingMigrations(migrations, migrationRows).length) {
    throw new Error(
      `Database migrations incomplete. Applied ${appliedMigrations} of ${expectedMigrations} migration files.`,
    );
  }

  const probedTables = await Promise.all(
    probes.map(async (probe) => {
      try {
        await probe.run(exec);
        return probe.name;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        throw new Error(`Database schema probe failed for ${probe.name}: ${message}`, {
          cause: err,
        });
      }
    }),
  );

  return { appliedMigrations, expectedMigrations, probedTables };
};
