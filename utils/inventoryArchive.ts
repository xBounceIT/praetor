import type { ArchiveRow } from '@/services/api/inventory';

export const archiveFields = ['code', 'archiveEmployee', 'assignedOn', 'archiveReturn'] as const;

export type InvalidCell = { row: number; field: (typeof archiveFields)[number] };

export function parseArchiveRows(value: string): ArchiveRow[] | InvalidCell | null {
  const rows: ArchiveRow[] = [];
  const lines = value.split(/\r?\n/);
  for (const [index, line] of lines.entries()) {
    if (/^[ \t]*$/.test(line)) continue;
    if (rows.length >= 200) return null;
    const cells = line.split('\t', archiveFields.length + 1);
    for (const [column, raw] of cells.entries()) {
      const field = archiveFields[column];
      if (!field) return null;
      const cell = raw.trim();
      // Tabs and line breaks are forbidden even in quotes. Require a complete quoted
      // cell before accepting any delimiter, so its continuation can never become a row.
      if (/\p{Cc}/u.test(raw) || (cell.startsWith('"') && !/^"(?:[^"]|"")*"$/.test(cell))) {
        return { row: index + 1, field };
      }
      cells[column] = cell.startsWith('"') ? cell.slice(1, -1).replaceAll('""', '"').trim() : cell;
    }
    const [code, employee, effectiveOn, returnedOn] = cells;
    if (
      !code ||
      code.length > 100 ||
      employee?.length > 255 ||
      (effectiveOn && returnedOn && returnedOn < effectiveOn)
    )
      return null;
    rows.push({
      code,
      employee: employee || null,
      effectiveOn: effectiveOn || null,
      returnedOn: returnedOn || null,
    });
  }
  return rows.length ? rows : null;
}
