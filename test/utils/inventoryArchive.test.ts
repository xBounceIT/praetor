import { expect, test } from 'bun:test';
import { parseArchiveRows } from '../../utils/inventoryArchive';

test('rejects the entire paste at the original cell, including escaped quotes and edge controls', () => {
  for (const control of ['\n', '\r\n', '\r', '\t', '\u000b', '\u007f', '\u0085']) {
    for (const person of [`"A ""B""${control}C"`, `"${control}Ada"`, `"Ada${control}"`]) {
      expect(parseArchiveRows(`FIRST\r\n\r\nPC\t${person}\t2021-01-02\t2021-05-01\nLAST`)).toEqual({
        row: 3,
        field: 'archiveEmployee',
      });
    }
  }
});

test('rejects incomplete quotes and control characters without trimming them away', () => {
  for (const value of ['"open', '"closed"suffix', '"escaped""', ' "a\nb"', 'Ada\u000b']) {
    expect(parseArchiveRows('PC\t' + value)).toEqual({ row: 1, field: 'archiveEmployee' });
  }
  expect(parseArchiveRows('"PC\t01"')).toEqual({ row: 1, field: 'code' });
  expect(parseArchiveRows('PC\t\t"2020-\n02-29"')).toEqual({ row: 1, field: 'assignedOn' });
  expect(parseArchiveRows('PC\t\t\t"\t"')).toEqual({ row: 1, field: 'archiveReturn' });
});

test('decodes spreadsheet quoting once and keeps missing values in place', () => {
  expect(parseArchiveRows('"PC-1"\t" Èva ""Ada"" "\t""\t"2020-02-29"\r\nOLD\t""\r\n')).toEqual([
    { code: 'PC-1', employee: 'Èva "Ada"', effectiveOn: null, returnedOn: '2020-02-29' },
    { code: 'OLD', employee: null, effectiveOn: null, returnedOn: null },
  ]);
});

test('keeps archive batch, code, person and column limits', () => {
  expect(parseArchiveRows('A\n'.repeat(200))).toHaveLength(200);
  expect(parseArchiveRows('A\n'.repeat(201))).toBeNull();
  for (const bad of ['""', 'A'.repeat(101), 'A\t"' + 'b'.repeat(256) + '"', 'A\t\t\t\textra']) {
    expect(parseArchiveRows('OK\n' + bad)).toBeNull();
  }
});
