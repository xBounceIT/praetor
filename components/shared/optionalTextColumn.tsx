import type { Column } from './StandardTable';

export function optionalTextColumn<T>(header: string, accessorKey: keyof T): Column<T> {
  return {
    header,
    accessorKey,
    defaultHidden: true,
    // Named views can be shared. Filters would put row text into their configuration.
    disableFiltering: true,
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
