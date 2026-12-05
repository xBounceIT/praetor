import type { Column } from './StandardTable';

export function optionalTextColumn<T>(header: string, accessorKey: keyof T): Column<T> {
  return {
    header,
    accessorKey,
    defaultHidden: true,
    minWidth: 112,
    cell: ({ value }) => {
      const text = typeof value === 'string' ? value.trim() : '';
      return (
        <span className="block truncate text-foreground" title={text || undefined}>
          {text || '—'}
        </span>
      );
    },
  };
}
