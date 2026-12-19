import type { ReactNode } from 'react';

/**
 * GLOBAL-UX-02A/C: the five data states a figure or panel can be in. They are never conflated:
 * `value` a confirmed figure (a confirmed zero is a value), `loading` still being read, `unavailable` the read failed or the source is down,
 * `disabled` the feature control is off in this environment, `unauthorized` the role may not see it.
 */
export type DataState = 'value' | 'loading' | 'unavailable' | 'disabled' | 'unauthorized';

export type StateLabels = Partial<Record<Exclude<DataState, 'value'>, string>>;

export type Figure = { state: 'value'; value: number } | { state: Exclude<DataState, 'value'> };

export const figureOf = (
  value: number | null | undefined,
  state: Exclude<DataState, 'value'> = 'unavailable',
): Figure =>
  typeof value === 'number' && Number.isFinite(value) ? { state: 'value', value } : { state };

/** Compact display of a figure: a number only when confirmed; a dash (with an accessible state name) otherwise. */
export function FigureText({
  figure,
  labels,
  format = String,
}: {
  figure: Figure;
  labels: StateLabels;
  format?: (n: number) => string;
}) {
  if (figure.state === 'value') return <span className="tabular-nums">{format(figure.value)}</span>;
  return (
    <span title={labels[figure.state] ?? labels.unavailable}>
      <span aria-hidden="true">{figure.state === 'loading' ? '…' : '—'}</span>
      <span className="sr-only">{labels[figure.state] ?? labels.unavailable}</span>
    </span>
  );
}

/** Empty, feature-disabled, unauthorized or unavailable notice for a whole panel: one shared look, role=status so it is announced. */
export function StateNotice({
  kind,
  children,
  className = '',
}: {
  kind: 'empty' | 'disabled' | 'unauthorized' | 'unavailable' | 'loading';
  children: ReactNode;
  className?: string;
}) {
  return (
    <p
      role="status"
      data-state={kind}
      className={`rounded-[var(--ds-radius)] bg-current/5 px-3 py-2 text-[length:var(--ds-text-secondary)] opacity-90 ${className}`}
    >
      {children}
    </p>
  );
}
