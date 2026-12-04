import { describe, expect, test } from 'bun:test';

const dockerfile = await Bun.file(new URL('../Dockerfile', import.meta.url)).text();
const stages = dockerfile.split(/\r?\n/).flatMap((line) => {
  const from = line.match(/^\s*FROM(?:\s+--\S+)*\s+(\S+)(?:\s+AS\s+(\S+))?/i);
  return from ? [{ image: from[1], alias: from[2] }] : [];
});

describe('Dockerfile base images', () => {
  test('pins every image tag to an immutable SHA-256 digest', () => {
    const internal = new Set(['scratch']);
    const baseImages = [];
    for (const { image, alias } of stages) {
      if (!internal.has(image)) baseImages.push(image);
      if (alias) internal.add(alias);
    }
    expect(baseImages).not.toHaveLength(0);

    for (const image of baseImages) {
      expect(image).toMatch(/^[^@\s]+:[^@\s]+@sha256:[a-f0-9]{64}$/);
    }
  });
});
