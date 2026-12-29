'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle, Progress } from '@/components/ui';
import { useGuidanceState } from '@/lib/guidance/store';
import { useGuidance } from './guidance-provider';

export interface ActivationStepLabel { id: string; label: string; done: boolean }

/**
 * UGS-01B/C/H: the single activation window. Its content changes step by step; it never opens a second window. Closing it only pauses the
 * guide (a browser preference); it never records or fakes an operational requirement, which each step re-reads from the backend.
 * It opens by itself only when `automatic` (new or partially configured account) and the person has not paused it, and reopens from the
 * resume button, from Help & Tutorials or with `?guide=activation`.
 */
export function ActivationDialog({ scope, step, total, title, intro, steps, children, automatic = true, testId = 'ugs-activation-dialog', pauseLabel, forceOpen = false, showResume = true }: {
  scope: string; step: number; total: number; title: string; intro?: string | undefined; steps?: ActivationStepLabel[] | undefined; children: ReactNode; automatic?: boolean; testId?: string; pauseLabel?: string;
  /** Opens on arrival, for example from a business's join link, whatever the paused state. */
  forceOpen?: boolean;
  /** False once there is nothing left to continue: the "Continue getting started" button is then hidden (the guide still opens from Help or ?guide=activation). */
  showResume?: boolean;
}) {
  const t = useTranslations('loyalty.guidance');
  const guidance = useGuidance();
  const params = useSearchParams();
  const [state, update] = useGuidanceState(scope);
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const requested = params?.get('guide') === 'activation';

  useEffect(() => { setMounted(true); }, []);
  useEffect(() => {
    if (!mounted) return;
    if (requested || forceOpen) setOpen(true);
    else if (automatic && !state.activation.paused) setOpen(true);
  // Decided on mount and when a resume is requested only: a later save must not reopen a window the person closed.
  }, [mounted, requested]); // automatic and the paused flag are read once, deliberately

  const setActivationOpen = guidance?.setActivationOpen;
  useEffect(() => {
    setActivationOpen?.(open);
    return () => setActivationOpen?.(false);
  }, [open, setActivationOpen]);
  useEffect(() => {
    if (open) update((s) => (s.activation.lastStep === step ? s : { ...s, activation: { ...s.activation, lastStep: step } }));
  }, [open, step, update]);

  function change(value: boolean) {
    setOpen(value);
    update((s) => ({ ...s, activation: { ...s.activation, paused: !value } }));
  }

  return (
    <>
      {showResume ? <Button type="button" variant="outline" data-guide="guidance-resume" onClick={() => change(true)}>{t('resume')}</Button> : null}
      <Dialog open={open} onOpenChange={change}>
        <DialogContent data-testid={testId} className="max-w-[min(36rem,calc(100vw-1.5rem))] space-y-4 p-4 sm:p-6">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{t('stepOf', { current: step, total })}</DialogDescription>
          {intro ? <p className="text-sm text-neutral-700">{intro}</p> : null}
          <Progress value={(step / total) * 100} aria-label={t('stepOf', { current: step, total })} />
          {steps ? (
            <ol className="flex flex-wrap gap-x-3 gap-y-1 text-xs" aria-label={title}>
              {steps.map((entry, index) => (
                <li key={entry.id} aria-current={index + 1 === step ? 'step' : undefined} className={index + 1 === step ? 'font-semibold' : 'text-neutral-600'}>
                  <span aria-hidden="true">{entry.done ? '✓ ' : `${index + 1}. `}</span>{entry.label}
                </li>
              ))}
            </ol>
          ) : null}
          <div className="space-y-3">{children}</div>
          <Button type="button" variant="ghost" onClick={() => change(false)}>{pauseLabel ?? t('pause')}</Button>
        </DialogContent>
      </Dialog>
    </>
  );
}
