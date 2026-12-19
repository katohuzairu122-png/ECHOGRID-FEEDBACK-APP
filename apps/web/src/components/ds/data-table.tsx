import * as React from 'react';
import { cn } from '@/lib/utils';

export interface DataColumn<Row> {
  key: string;
  header: string;
  cell: (row: Row) => React.ReactNode;
  /** The column that titles the stacked card below 640 px (the first column when none is marked). */
  primary?: boolean;
  /** Right-align numeric content. */
  numeric?: boolean;
}

/**
 * GLOBAL-UX-02 shared responsive data table. From 640 px a real table with a sticky header inside a horizontally scrollable
 * region (never page overflow); below it each row is a stacked card with the primary column as its title and the other
 * columns as label/value pairs. Server-renderable; `empty` is shown when there are no rows (never a zero that is not real).
 */
export function DataTable<Row>({
  caption,
  columns,
  rows,
  rowKey,
  empty,
  className,
}: {
  caption: string;
  columns: DataColumn<Row>[];
  rows: Row[];
  rowKey: (row: Row) => string;
  empty: React.ReactNode;
  className?: string;
}) {
  if (rows.length === 0)
    return (
      <div
        data-testid="data-table-empty"
        className="rounded-[var(--ds-radius)] border border-current/15 p-4 text-sm"
      >
        {empty}
      </div>
    );
  const primary = columns.find((c) => c.primary) ?? columns[0]!;
  const rest = columns.filter((c) => c !== primary);
  return (
    <div data-testid="data-table" className={cn('min-w-0', className)}>
      <div className="hidden max-w-full overflow-x-auto sm:block">
        <table className="w-full min-w-0 border-collapse text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              {columns.map((c) => (
                <th
                  key={c.key}
                  scope="col"
                  className={cn(
                    'sticky top-0 border-b border-current/20 px-3 py-2 text-start font-semibold',
                    c.numeric && 'text-end',
                  )}
                >
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={rowKey(r)} className="border-b border-current/10">
                {columns.map((c) => (
                  <td
                    key={c.key}
                    className={cn(
                      'min-h-11 break-words px-3 py-2 align-top',
                      c.numeric && 'text-end tabular-nums',
                    )}
                  >
                    {c.cell(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="space-y-2 sm:hidden" aria-label={caption}>
        {rows.map((r) => (
          <li key={rowKey(r)} className="rounded-[var(--ds-radius)] border border-current/15 p-3">
            <div className="break-words font-semibold">{primary.cell(r)}</div>
            <dl className="mt-1 grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
              {rest.map((c) => (
                <React.Fragment key={c.key}>
                  <dt className="opacity-70">{c.header}</dt>
                  <dd className={cn('min-w-0 break-words', c.numeric && 'tabular-nums')}>
                    {c.cell(r)}
                  </dd>
                </React.Fragment>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </div>
  );
}
