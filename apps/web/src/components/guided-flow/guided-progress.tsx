import { cn } from '@/lib/utils';

export interface GuidedProgressStep { id: string; label: string }

/** Step list with `aria-current="step"`. `statusText` ("Step 2 of 6", already translated by the caller) is announced politely. */
export function GuidedProgress({ steps, currentId, label, statusText, completed }: {
  steps: readonly GuidedProgressStep[]; currentId: string; label: string; statusText: string; completed?: ReadonlySet<string>;
}) {
  return (
    <div>
      <p className="sr-only" role="status" aria-live="polite">{statusText}</p>
      <ol className="flex flex-wrap gap-2" aria-label={label}>
        {steps.map((step, i) => (
          <li
            key={step.id}
            aria-current={step.id === currentId ? 'step' : undefined}
            data-completed={completed?.has(step.id) ? 'true' : undefined}
            className={cn('rounded-full border px-3 py-1 text-xs', step.id === currentId ? 'border-neutral-900 font-semibold' : 'border-neutral-300 text-neutral-600')}
          >
            {i + 1}. {step.label}
          </li>
        ))}
      </ol>
    </div>
  );
}
