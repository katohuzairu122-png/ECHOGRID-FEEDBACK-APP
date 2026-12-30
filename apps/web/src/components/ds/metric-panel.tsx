import Link from 'next/link';
import type { ReactNode } from 'react';
import { FigureText, type StateLabels, type Figure } from './state';

export interface MetricItemData {
  key: string;
  label: string;
  figure: Figure;
  href?: string;
}

/**
 * GLOBAL-UX-02C: one panel holding a group of related metrics (replaces one bordered card per figure). Items share a single border, have equal
 * height (a grid row stretches), wrap their label, and each links to the workspace or list that owns the figure. The grid adapts to width: 2 columns
 * on a phone, 3 from 640 px, up to 6 on a wide desktop.
 */
export function MetricPanel({
  title,
  items,
  stateLabels,
  note,
  id,
  prefetch,
  columns,
}: {
  title: string;
  items: MetricItemData[];
  stateLabels: StateLabels;
  note?: ReactNode;
  id: string;
  prefetch?: boolean;
  columns?: 4;
}) {
  return (
    <section
      aria-labelledby={id}
      data-testid="metric-panel"
      className="rounded-[var(--ds-radius)] border border-neutral-200 p-[var(--ds-card-pad)]"
    >
      <h2 id={id} className="mb-2 text-[length:var(--ds-h2)] font-semibold">
        {title}
      </h2>
      <ul className={`grid grid-cols-2 gap-x-[var(--ds-gap)] gap-y-1 ${columns === 4 ? "sm:grid-cols-4" : "sm:grid-cols-3 xl:grid-cols-6"}`}>
        {items.map((item) => (
          <li key={item.key} className="min-w-0">
            {(() => {
              const content = <>
                <span className="text-[length:var(--ds-text-secondary)] leading-tight opacity-80">{item.label}</span>
                <span className="text-xl font-semibold leading-tight"><FigureText figure={item.figure} labels={stateLabels} /></span>
              </>;
              const base = 'flex min-h-[var(--ds-control)] flex-col justify-between rounded-md px-1 py-1';
              return item.href ? (
                <Link href={item.href} {...(prefetch === undefined ? {} : { prefetch })} data-testid={`stat-${item.key}`}
                  className={`${base} hover:bg-current/5 focus-visible:outline-[length:2px] focus-visible:outline-offset-[-2px] focus-visible:outline-brand-600`}>{content}</Link>
              ) : <div className={base} data-testid={`stat-${item.key}`}>{content}</div>;
            })()}
          </li>
        ))}
      </ul>
      {note ? (
        <div className="mt-2 border-t border-neutral-200 pt-2 text-[length:var(--ds-text-secondary)]">
          {note}
        </div>
      ) : null}
    </section>
  );
}
