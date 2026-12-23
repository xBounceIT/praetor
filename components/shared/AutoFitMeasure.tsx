import { isValidElement, type ReactNode, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Table, TableBody, TableCell, TableRow } from '../ui/table';

export type AutoFitSample<T> = {
  data: T[];
  fontSize: string;
  fontSizeClass: string;
  columns: { id: string; className: string; render: (row: T) => ReactNode }[];
};

// Ordinary labels inherit the cell font in StandardTable. A single block of
// lines gets the browser's widest shaped text run without mounting one DOM
// subtree per value. Keep badges, icons and other rich cells intact.
function plainText(node: ReactNode) {
  if (
    isValidElement<{ children: ReactNode; className?: string }>(node) &&
    (node.type === 'span' || node.type === 'div' || node.type === 'p') &&
    !/(?:^|\s)(?:hidden|sr-only|tabular-nums|m[rlx]?-|min-w-|w-)/.test(
      node.props.className ?? '',
    ) &&
    Object.keys(node.props).every((key) => key === 'className' || key === 'children')
  ) {
    node = node.props.children;
  }
  if (typeof node === 'string' || typeof node === 'number' || typeof node === 'bigint') {
    return String(node).replace(/[\t\r\n ]+/g, ' ');
  }
  return null;
}

// Bound both formatting work and React subtrees per frame. Never build a
// second copy of the full table, even when every row contains custom cells.
const CELLS_PER_FRAME = 768;
const RICH_CELLS_PER_FRAME = 64;

function prepareBatch<T>({ data, columns }: AutoFitSample<T>, start: number) {
  const values = columns.map(() => ({ lines: new Set<string>(), rich: [] as ReactNode[] }));
  const limit = Math.min(
    data.length,
    start + Math.max(1, Math.floor(CELLS_PER_FRAME / columns.length)),
  );
  let richCount = 0;
  let end = start;
  while (end < limit && richCount < RICH_CELLS_PER_FRAME) {
    for (const [index, column] of columns.entries()) {
      const node = column.render(data[end]);
      if (node == null || typeof node === 'boolean') continue;
      const text = plainText(node);
      if (text !== null) values[index].lines.add(text);
      else {
        values[index].rich.push(<div key={end}>{node}</div>);
        richCount++;
      }
    }
    end++;
  }
  return { end, values };
}

export default function AutoFitMeasure<T>({
  sample,
  onMeasured,
}: {
  sample: AutoFitSample<T>;
  onMeasured: (result: { sample: AutoFitSample<T>; widths: Map<string, number> }) => void;
}) {
  const { data, columns, fontSize, fontSizeClass } = sample;
  const row = useRef<HTMLTableRowElement>(null);
  const [batch, setBatch] = useState({ sample, start: 0, widths: new Map<string, number>() });
  if (batch.sample !== sample) setBatch({ sample, start: 0, widths: new Map() });
  const { end, values } = useMemo(() => prepareBatch(sample, batch.start), [sample, batch.start]);

  useLayoutEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (!row.current) return;
      const widths = new Map(batch.widths);
      // All reads precede the next render. Let the browser compute box sizes,
      // including cell padding, gaps, formatting and custom label typography.
      for (const [index, cell] of Array.from(row.current.cells).entries()) {
        const id = columns[index].id;
        widths.set(
          id,
          Math.max(widths.get(id) ?? 0, Math.ceil(cell.getBoundingClientRect().width)),
        );
      }
      if (end < data.length) setBatch({ sample, start: end, widths });
      else onMeasured({ sample, widths });
    });
    return () => cancelAnimationFrame(frame);
  }, [batch, columns, data.length, end, onMeasured, sample]);

  return (
    <fieldset
      disabled
      inert
      aria-hidden="true"
      className="invisible fixed top-0 left-0 size-0 min-w-0 overflow-hidden [contain:strict]"
    >
      <Table data-auto-fit className="w-max table-auto">
        <TableBody>
          <TableRow ref={row} data-standard-table-font-size={fontSize} className={fontSizeClass}>
            {columns.map((column, index) => (
              <TableCell key={column.id} className={column.className}>
                {values[index].lines.size > 0 && (
                  <div style={{ whiteSpace: 'pre' }}>
                    {Array.from(values[index].lines).join('\n')}
                  </div>
                )}
                {values[index].rich}
              </TableCell>
            ))}
          </TableRow>
        </TableBody>
      </Table>
    </fieldset>
  );
}
