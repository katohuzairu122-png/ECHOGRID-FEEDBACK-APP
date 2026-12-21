'use client';

import { useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Button, Dialog, DialogContent, DialogTitle, DialogDescription, Progress } from '@/components/ui';

export type GuideTopic = 'businessLoyalty' | 'serveCustomers' | 'customerLoyalty';
const explanations = {
  businessLoyalty: ['loyalty.staff.accounts.description', 'loyalty.programmes.setup.intro', 'loyalty.staff.serve.subtitle'],
  serveCustomers: ['loyalty.staff.serve.subtitle', 'loyalty.staff.serve.scanFieldHint', 'loyalty.staff.serve.continuation.purchaseHint'],
  customerLoyalty: ['loyalty.customer.wallet.intro', 'loyalty.customer.scanBusiness.body', 'loyalty.customer.rewardWallet.intro'],
} as const;

/** A read-only contextual tutorial: it highlights a semantic page region, never
 * invokes a mutation or clicks a live control. No target is treated as a success. */
export function PageTutorial({ topic, scope }: { topic: GuideTopic; scope: string }) {
  const t = useTranslations();
  const format = useFormatter();
  const steps = explanations[topic];
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [completed, setCompleted] = useState(false);
  const key = 'tentaship:ugs:v1:tutorial:' + scope + ':' + topic;
  useEffect(() => {
    try { setCompleted(localStorage.getItem(key) === 'complete'); } catch { setCompleted(false); }
  }, [key]);
  useEffect(() => {
    if (!open) return;
    const target = document.querySelector<HTMLElement>(`[data-ugs-topic="${topic}"]`);
    if (!target) return;
    target.classList.add('outline-solid', 'outline-2', 'outline-brand-600', 'outline-offset-2');
    return () => target.classList.remove('outline-solid', 'outline-2', 'outline-brand-600', 'outline-offset-2');
  }, [open, topic]);
  function launch() { setStep(0); setOpen(true); }
  function dismiss() {
    setOpen(false);
    try { if (!completed) localStorage.setItem(key, 'dismissed'); } catch { /* optional preference */ }
  }
  function next() {
    if (step < steps.length - 1) { setStep(step + 1); return; }
    try { localStorage.setItem(key, 'complete'); } catch { /* optional preference */ }
    setCompleted(true); setOpen(false);
  }
  return <div className="flex flex-wrap items-center gap-2">
    <Button type="button" variant="ghost" size="sm" onClick={launch}>{t('landing.lp.live.title')}</Button>
    {completed && <span className="text-xs text-neutral-600">{t('loyalty.staff.confirmation.done')}</span>}
    <a href="/support" className="text-sm underline">{t('common.workspace.support')}</a>
    <Dialog open={open} onOpenChange={(value) => { if (!value) dismiss(); }}>
      <DialogContent className="max-w-[min(30rem,calc(100vw-2rem))] space-y-4">
        <DialogTitle>{t('landing.lp.live.title')}</DialogTitle>
        <DialogDescription>{t('landing.lp.live.step') + ' ' + format.number(step + 1) + ' / ' + format.number(steps.length)}</DialogDescription>
        <Progress value={(step + 1) / steps.length * 100} />
        <p>{t(steps[step]!)}</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={step === 0} onClick={() => setStep(step - 1)}>{t('common.workspace.back')}</Button>
          <Button type="button" onClick={next}>{t(step === steps.length - 1 ? 'loyalty.staff.confirmation.done' : 'loyalty.purchases.next')}</Button>
          <Button type="button" variant="ghost" onClick={dismiss}>{t('feedback.submit.skip')}</Button>
        </div>
      </DialogContent>
    </Dialog>
  </div>;
}
