import { expect, test } from 'bun:test';
import { archiveImport } from '../../schemas/inventoryArchive.ts';

test('archive import rejects edge controls before trimming ordinary spaces', () => {
  const row = { code: ' PC ', employee: ' Eva ' };
  expect(archiveImport.parse({ rows: [row] }).rows).toEqual([{ code: 'PC', employee: 'Eva' }]);
  for (const field of ['code', 'employee']) {
    for (const value of ['Eva\t', '\nEva', 'Eva\r\n', '\u000bEva']) {
      expect(archiveImport.safeParse({ rows: [row, { ...row, [field]: value }] }).success).toBe(
        false,
      );
    }
  }
});
