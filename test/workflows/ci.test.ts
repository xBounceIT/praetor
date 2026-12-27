import { describe, expect, test } from 'bun:test';

const workflow = await Bun.file(new URL('../../.github/workflows/ci.yml', import.meta.url)).text();
const dependabot = await Bun.file(new URL('../../.github/dependabot.yml', import.meta.url)).text();
const scanStepMarker = '      - name: Scan postgres logs for FATAL/PANIC';
const scanStepIndex = workflow.indexOf(scanStepMarker);
if (scanStepIndex < 0) throw new Error('Postgres log scan step not found');
const nextStepIndex = workflow.indexOf('\n      - name:', scanStepIndex + scanStepMarker.length);
const scanStep = workflow.slice(scanStepIndex, nextStepIndex < 0 ? undefined : nextStepIndex);
const remoteActionReferences = [
  ...workflow.matchAll(/^[ \t]*(?:-[ \t]+)?uses:[ \t]+([^ \t#\r\n]+)/gm),
]
  .map((match) => match[1])
  .filter((reference) => !reference.startsWith('./'));

describe('CI action supply-chain safety', () => {
  test('pins every remote action to a full commit SHA', () => {
    expect(remoteActionReferences.length).toBeGreaterThan(0);

    for (const reference of remoteActionReferences) {
      expect(reference).toMatch(/^[^@\s]+@[0-9a-f]{40}$/);
    }
  });

  test('keeps pinned actions current through Dependabot', () => {
    expect(dependabot).toMatch(/package-ecosystem:\s*github-actions/);
    expect(dependabot).toMatch(/interval:\s*weekly/);
  });
});

test('CI runs migrations once with the PostgreSQL image used by both Compose files', async () => {
  const compose = Bun.YAML.parse(
    await Bun.file(new URL('../../docker-compose.yml', import.meta.url)).text(),
  ) as { services: { postgres: { image: string } } };
  const customer = Bun.YAML.parse(
    await Bun.file(new URL('../../deploy/docker-compose.customer.yml', import.meta.url)).text(),
  );
  const { jobs } = Bun.YAML.parse(workflow) as {
    jobs: Record<string, { services?: Record<string, { image: string }> }>;
  };
  const postgresServices = Object.values(jobs)
    .flatMap((job) => Object.entries(job.services ?? {}))
    .filter(
      ([name, service]) => name === 'postgres' || /(^|\/)postgres([:@]|$)/.test(service.image),
    );
  const image = compose.services.postgres.image;

  expect(image).toBeString();
  expect(customer).toHaveProperty('services.postgres.image', image);
  expect(postgresServices).toHaveLength(1);
  expect(jobs['db-migrations']).toHaveProperty('services.postgres.image', image);
  expect(jobs['db-migrations']).not.toHaveProperty('strategy.matrix');
});

describe('CI Postgres log scan', () => {
  test('ignores expected startup and shutdown FATAL messages', () => {
    expect(scanStep).toContain(`grep -vF 'the database system is starting up'`);
    expect(scanStep).toContain(`grep -vF 'the database system is shutting down'`);
  });

  test('still fails on other FATAL or PANIC messages', () => {
    expect(scanStep).toContain(`grep -nE '\\b(FATAL|PANIC):' logs/postgres.log`);
    expect(scanStep).toContain('Postgres logged an unexpected FATAL or PANIC');
    expect(scanStep).toContain('exit 1');
  });
});

test('CI uses the Bun release shipped in the application image', async () => {
  const dockerfile = await Bun.file(new URL('../../Dockerfile', import.meta.url)).text();
  const version = /^FROM oven\/bun:([\d.]+)-slim@\S+ AS release$/m.exec(dockerfile)?.[1];
  expect(version).toBeDefined();

  const { env, jobs } = Bun.YAML.parse(workflow) as {
    env?: { BUN_VERSION?: string };
    jobs: Record<string, { steps?: { uses?: string; with?: Record<string, string> }[] }>;
  };
  expect(env?.BUN_VERSION).toBe(version);
  const setups = Object.values(jobs)
    .flatMap((job) => job.steps ?? [])
    .filter((step) => step.uses?.startsWith('oven-sh/setup-bun@'));
  expect(setups.length).toBeGreaterThan(0);
  for (const step of setups) {
    expect(step.with?.['bun-version']).toBe('${{ env.BUN_VERSION }}');
  }
});
