import { expect, test } from 'bun:test';
import { readdirSync } from 'node:fs';

test('the active Drizzle journal lists every numbered SQL migration once, in order', async () => {
  const migrations = new URL('../../db/initial/', import.meta.url);
  const { entries } = (await Bun.file(new URL('meta/_journal.json', migrations)).json()) as {
    entries: { idx: number; tag: string }[];
  };
  const files = readdirSync(migrations)
    .filter((file) => file.endsWith('.sql'))
    .sort();

  expect(files[0]).toBe('0000_praetor_baseline.sql');
  expect(entries.map(({ idx, tag }) => ({ idx, tag }))).toEqual(
    files.map((file, idx) => {
      expect(file.startsWith(`${String(idx).padStart(4, '0')}_`), file).toBe(true);
      return { idx, tag: file.slice(0, -4) };
    }),
  );
});
