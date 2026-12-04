import { runDrizzleMigrations } from './migrationsRunner.ts';
import { type DbReadinessResult, verifyDbReadiness } from './readiness.ts';

export const prepareDatabaseForStartup = async (): Promise<DbReadinessResult> => {
  await runDrizzleMigrations();
  return verifyDbReadiness();
};
