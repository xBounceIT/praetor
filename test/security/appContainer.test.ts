import { describe, expect, test } from 'bun:test';

const dockerfile = await Bun.file(new URL('../../Dockerfile', import.meta.url)).text();
const dependabot = await Bun.file(new URL('../../.github/dependabot.yml', import.meta.url)).text();

const baseImages = dockerfile
  .split(/\r?\n/)
  .map((line) => line.match(/^\s*FROM(?:\s+--\S+)*\s+(\S+)/i)?.[1])
  .filter((image): image is string => image !== undefined);
const dockerDependabotUpdate = dependabot
  .split(/\r?\n(?= {2}- package-ecosystem:)/)
  .find((update) => /package-ecosystem:\s*docker/.test(update));

describe('Praetor image supply-chain safety', () => {
  test('pins every Bun base image to an immutable digest', () => {
    expect(baseImages.length).toBeGreaterThan(0);

    for (const image of baseImages) {
      expect(image).toMatch(/^oven\/bun:[^@\s]+@sha256:[0-9a-f]{64}$/);
    }
  });

  test('defaults to production and runs as the Bun user on an unprivileged port', () => {
    const runtimeStage = dockerfile.slice(dockerfile.lastIndexOf('\nFROM '));
    expect(runtimeStage).toMatch(/^ENV NODE_ENV=production(?:\s|$)/m);
    expect(runtimeStage).toMatch(/^USER bun$/m);
    expect(runtimeStage).toMatch(/^EXPOSE 8080$/m);
    expect(runtimeStage).toContain('CMD ["bun", "run", "start"]');
  });

  test('keeps pinned Docker image digests current through Dependabot', () => {
    expect(dockerDependabotUpdate).toBeDefined();
    expect(dockerDependabotUpdate).toMatch(/directory:\s*\/\s*$/m);
    expect(dockerDependabotUpdate).toMatch(/interval:\s*weekly/);
  });
});
