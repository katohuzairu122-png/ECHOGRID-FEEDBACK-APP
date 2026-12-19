import * as React from 'react';
import { cn } from '@/lib/utils';

export interface CompactListItem {
  id: string;
  title: React.ReactNode;
  meta?: React.ReactNode;
  trailing?: React.ReactNode;
}

/**
 * GLOBAL-UX-02 compact data list: a dense title / meta / trailing-value row for lists that do not need table columns.
 * Rows are at least 44 px high; long titles wrap inside the row and never overflow.
 */
export function CompactList({
  label,
  items,
  empty,
  className,
}: {
  label: string;
  items: CompactListItem[];
  empty: React.ReactNode;
  className?: string;
}) {
  if (items.length === 0)
    return (
      <div
        data-testid="compact-list-empty"
        className="rounded-[var(--ds-radius)] border border-current/15 p-4 text-sm"
      >
        {empty}
      </div>
    );
  return (
    <ul
      aria-label={label}
      data-testid="compact-list"
      className={cn(
        'divide-y divide-current/10 rounded-[var(--ds-radius)] border border-current/15',
        className,
      )}
    >
      {items.map((i) => (
        <li
          key={i.id}
          className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2"
        >
          <div className="min-w-0 flex-1 basis-40">
            <div className="break-words text-sm font-medium">{i.title}</div>
            {i.meta ? <div className="break-words text-xs opacity-70">{i.meta}</div> : null}
          </div>
          {i.trailing ? <div className="text-sm tabular-nums">{i.trailing}</div> : null}
        </li>
      ))}
    </ul>
  );
}
