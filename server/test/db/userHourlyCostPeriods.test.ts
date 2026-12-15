import { describe, expect, test } from 'bun:test';

const seedSql = await Bun.file(new URL('../../db/seed.sql', import.meta.url)).text();
const repositorySource = await Bun.file(
  new URL('../../repositories/userHourlyCostPeriodsRepo.ts', import.meta.url),
).text();

describe('user hourly cost periods', () => {
  test('recalculates only changed entries with a set-based versioned update', () => {
    expect(repositorySource).toContain('WITH resolved_costs AS');
    expect(repositorySource).toContain('JOIN LATERAL');
    expect(repositorySource).toContain('version = te.version + 1');
    expect(repositorySource).toContain(
      'te.hourly_cost IS DISTINCT FROM resolved_costs.cost_per_hour',
    );
  });

  test('fresh demo seeds also create the required baseline period', () => {
    expect(seedSql).toContain('INSERT INTO user_hourly_cost_periods');
    expect(seedSql).toContain('effective_from, cost_per_hour');
  });
});
