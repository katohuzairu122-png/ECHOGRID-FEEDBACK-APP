'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Button, buttonVariants } from '@/components/ui';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import type { ActivationStepState } from '@/lib/guidance/activation';
import { useGuidance } from './guidance-provider';

export interface GuidedStep { id: string; state: ActivationStepState; href: string }

/**
 * UGS-01B/C: the guided activation wizard, one sequential modal. The steps are derived from authoritative backend state by the server and passed in:
 * this component stores no completion, only whether the user closed it, so closing never blocks the workspace and a refresh resumes at the first
 * unfinished step. Each step opens the existing, validated screen (no second form, no fabricated activation).
 */
export function GuidedActivation({ kind, steps, complete, completionActions }: {
  kind: 'business' | 'customer';
  steps: GuidedStep[];
  complete: boolean;
  completionActions?: { href: string; label: string }[];
}) {
  const g = useGuidance();
  const t = useTranslations(`guidance.${kind}Wizard`);
  const tc = useTranslations('guidance.wizard');
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const state = g?.state;
  const update = g?.update;

  // Remember that the wizard was shown while incomplete, so completing it later earns the completion screen.
  useEffect(() => {
    if (ready && state && update && !complete && !state.wizardStarted) update({ wizardStarted: true });
  }, [ready, state, update, complete]);

  if (!ready || !g || !state) return null;
  const showCompletion = complete && state.wizardStarted && !state.completionShown;
  const open = showCompletion || (!complete && !state.wizardDismissed);
  const currentIndex = steps.findIndex((s) => s.state === 'current');
  const doneCount = steps.filter((s) => s.state === 'done').length;

  if (!open) {
    return complete ? null : (
      <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-neutral-900">
        <span>{tc('resumeNote', { done: doneCount, total: steps.length })}</span>
        <Button type="button" size="sm" onClick={() => g.update({ wizardDismissed: false })}>{tc('resume')}</Button>
      </div>
    );
  }

  const close = () => (showCompletion ? g.update({ completionShown: true }) : g.update({ wizardDismissed: true }));

  return (
    <Dialog open onOpenChange={(next) => { if (!next) close(); }}>
      <DialogContent data-testid={`${kind}-wizard`} className="max-w-lg">
        {showCompletion ? (
          <div className="flex flex-col gap-3">
            <DialogTitle>{t('completeTitle')}</DialogTitle>
            <DialogDescription>{t('completeBody')}</DialogDescription>
            <div className="flex flex-col gap-2">
              {(completionActions ?? []).map((action) => (
                <Link key={action.href} href={action.href} onClick={close} className={buttonVariants({ variant: 'outline' })}>{action.label}</Link>
              ))}
              <Button type="button" onClick={close}>{tc('done')}</Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <div>
              <p className="text-xs text-neutral-600" aria-live="polite">{tc('stepCounter', { current: Math.max(currentIndex, 0) + 1, total: steps.length })}</p>
              <DialogTitle>{t('title')}</DialogTitle>
              <DialogDescription>{t('intro')}</DialogDescription>
            </div>
            <ol className="flex flex-col gap-2" aria-label={t('title')}>
              {steps.map((step, index) => (
                <li key={step.id} aria-current={step.state === 'current' ? 'step' : undefined}
                  className={`flex flex-col gap-1 rounded-lg border p-3 ${step.state === 'current' ? 'border-brand-600 bg-brand-50' : 'border-neutral-200'}`}>
                  <p className="text-sm font-medium">
                    {index + 1}. {t(`steps.${step.id}.title`)}{' '}
                    <span className="text-xs font-normal text-neutral-600">({tc(`state.${step.state}`)})</span>
                  </p>
                  {step.state !== 'done' ? <p className="text-sm text-neutral-700">{t(`steps.${step.id}.body`)}</p> : null}
                  {step.state === 'current' ? (
                    <Link href={step.href} className={`${buttonVariants({ size: 'sm' })} self-start`}>{t(`steps.${step.id}.cta`)}</Link>
                  ) : null}
                </li>
              ))}
            </ol>
            <Button type="button" variant="ghost" className="self-end" onClick={close}>{tc('later')}</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
