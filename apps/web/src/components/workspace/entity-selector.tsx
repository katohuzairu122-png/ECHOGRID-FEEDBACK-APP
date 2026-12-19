'use client';

import { useId, useMemo, useState } from 'react';
import Link from 'next/link';

export interface EntityOption { id: string; href: string; label: string; hint?: string }

/**
 * ADMIN-UX-01H: searchable selector for the business and customer workspaces. A disclosure holding a filter field and a list of real links, so the
 * choice is a normal navigation (deep link, history, refresh and bookmarks all work) and keyboard and screen-reader behaviour are the native ones.
 * The options come from the existing authorized list endpoints; the component adds no data and no access.
 */
export function EntitySelector({ currentLabel, options, labels }: { currentLabel: string; options: EntityOption[]; labels: { toggle: string; search: string; empty: string } }) {
  const [query, setQuery] = useState('');
  const inputId = useId();
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (q ? options.filter((o) => `${o.label} ${o.hint ?? ''}`.toLowerCase().includes(q)) : options).slice(0, 50);
  }, [options, query]);
  return (
    <details className="relative" data-testid="entity-selector">
      <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-md border border-neutral-300 px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 [&::-webkit-details-marker]:hidden">
        <span className="sr-only">{labels.toggle}: </span>
        <span className="max-w-[16rem] truncate">{currentLabel}</span>
        <span aria-hidden="true">▾</span>
      </summary>
      <div className="absolute z-20 mt-1 w-72 max-w-[calc(100vw-2rem)] rounded-lg border border-neutral-200 bg-white p-2 text-neutral-900 shadow-lg dark:bg-neutral-900 dark:text-neutral-100">
        <label htmlFor={inputId} className="sr-only">{labels.search}</label>
        <input id={inputId} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={labels.search} autoComplete="off" className="mb-2 min-h-11 w-full rounded-md border border-neutral-300 bg-transparent px-3 text-sm" />
        {shown.length === 0 ? (
          <p role="status" className="px-2 py-2 text-sm text-neutral-600">{labels.empty}</p>
        ) : (
          <ul className="max-h-64 overflow-y-auto">
            {shown.map((o) => (
              <li key={o.id}>
                <Link href={o.href} className="flex min-h-11 flex-col justify-center rounded px-2 text-sm hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-600 dark:hover:bg-neutral-800">
                  <span className="truncate">{o.label}</span>
                  {o.hint ? <span className="truncate text-xs text-neutral-600">{o.hint}</span> : null}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}
