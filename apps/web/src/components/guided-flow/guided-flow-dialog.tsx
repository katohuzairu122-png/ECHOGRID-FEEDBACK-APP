'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { GuidedProgress, type GuidedProgressStep } from './guided-progress';
import type { GuidedFlow } from './use-guided-flow';

export interface GuidedFlowLabels {
  steps: string; statusText: string; back: string; next: string; close: string;
  /** Final gate button. It names the consequence and is never the Next button. */
  confirm: string;
  /** Shown only when the flow has unsaved edits and the user tries to leave. Omit all three for a flow that holds nothing worth protecting. */
  unsavedPrompt?: string; keepEditing?: string; discard?: string;
}

/**
 * GUIDED-UX-01C: one guided step at a time in a dialog (from 640 px) or a bottom sheet (below). The feature renders the step content and owns the
 * actions; this component owns layout, focus, Escape and the close-with-unsaved-edits prompt. Closing never confirms anything.
 */
export function GuidedFlowDialog({ open, onOpenChange, flow, steps, title, description, labels, dirty = false, pending = false, canConfirm = true, onConfirm, children, testId }: {
  open: boolean; onOpenChange: (open: boolean) => void; flow: GuidedFlow; steps: readonly GuidedProgressStep[];
  title: string; description?: string; labels: GuidedFlowLabels; dirty?: boolean; pending?: boolean; canConfirm?: boolean;
  onConfirm: () => void; children: ReactNode; testId?: string;
}) {
  const [asking, setAsking] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (open) heading.current?.focus(); }, [open, flow.stepId]);
  useEffect(() => { if (!open) setAsking(false); }, [open]);

  const requestClose = (next: boolean) => {
    if (next) { onOpenChange(true); return; }
    if (dirty && !pending && labels.unsavedPrompt && labels.keepEditing && labels.discard) { setAsking(true); return; }
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={requestClose}>
      <DialogContent
        data-testid={testId}
        className={cn(
          'max-w-[40rem]',
          // Below 640 px the same content is a bottom sheet.
          'max-sm:bottom-0 max-sm:left-0 max-sm:top-auto max-sm:h-[calc(100dvh-1rem)] max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-b-none',
        )}
      >
        <DialogTitle>{title}</DialogTitle>
        {description ? <DialogDescription>{description}</DialogDescription> : null}
        <div className="mt-3">
          <GuidedProgress steps={steps} currentId={flow.stepId} label={labels.steps} statusText={labels.statusText} completed={flow.completed} />
        </div>
        <div className="mt-4" data-testid="guided-step">
          <h3 ref={heading} tabIndex={-1} className="mb-2 text-base font-semibold outline-none">{steps.find((s) => s.id === flow.stepId)?.label}</h3>
          {children}
        </div>
        {asking && labels.unsavedPrompt ? (
          <div role="alertdialog" aria-label={labels.unsavedPrompt} className="mt-4 rounded-md border border-neutral-300 p-3 text-sm" data-testid="guided-unsaved">
            <p>{labels.unsavedPrompt}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button type="button" variant="outline" onClick={() => setAsking(false)}>{labels.keepEditing}</Button>
              <Button type="button" variant="outline" onClick={() => { setAsking(false); onOpenChange(false); }}>{labels.discard}</Button>
            </div>
          </div>
        ) : null}
        <div className="mt-5 flex flex-wrap justify-between gap-2">
          <Button type="button" variant="outline" disabled={flow.isFirst || pending} onClick={flow.back}>{labels.back}</Button>
          {flow.isLast
            ? <Button type="button" disabled={pending || !canConfirm} onClick={onConfirm} data-testid="guided-confirm">{labels.confirm}</Button>
            : <Button type="button" disabled={pending} onClick={() => { flow.next(); }} data-testid="guided-next">{labels.next}</Button>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
