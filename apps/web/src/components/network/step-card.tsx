import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { StatusPill, type NetworkStatus } from './status-pill';

/**
 * One numbered step of a checklist, rendered as a list item. A finished step is quiet, the step the person should act on
 * next is emphasised (`current`), and the state is a pill with a shape cue, never colour alone.
 */
export function StepCard({
  index,
  status,
  statusLabel,
  title,
  note,
  detail,
  action,
  current = false,
}: {
  index: number;
  status: NetworkStatus;
  statusLabel: string;
  title: ReactNode;
  /** A small qualifier next to the title, for example "optional". */
  note?: ReactNode;
  detail: ReactNode;
  action?: ReactNode;
  current?: boolean;
}) {
  return (
    <li
      data-network-step=""
      data-current={current ? 'true' : undefined}
      aria-current={current ? 'step' : undefined}
      className={cn(
        'grid grid-cols-[2.25rem_1fr] items-start gap-x-3 gap-y-2 rounded-lg border p-4 sm:grid-cols-[2.25rem_1fr_auto]',
        current ? 'border-brand-500 bg-brand-50/40' : 'border-neutral-200',
        status === 'done' && 'opacity-80',
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'flex h-9 w-9 items-center justify-center rounded-full border text-sm font-semibold',
          status === 'done' ? 'border-success bg-success/10 text-success' : current ? 'border-brand-500 bg-brand-500 text-white' : 'border-neutral-300 text-neutral-600',
        )}
      >
        {status === 'done' ? '✓' : index}
      </span>
      <div className="min-w-0">
        <h3 className="font-semibold text-neutral-900">
          {title}
          {note ? <span className="ms-2 text-sm font-normal text-neutral-500">{note}</span> : null}
        </h3>
        <p className="mt-1 text-sm text-neutral-600">{detail}</p>
        {action ? <div className="mt-2 text-sm font-medium">{action}</div> : null}
      </div>
      <div className="col-start-2 sm:col-start-3 sm:row-start-1">
        <StatusPill status={status} label={statusLabel} />
      </div>
    </li>
  );
}
