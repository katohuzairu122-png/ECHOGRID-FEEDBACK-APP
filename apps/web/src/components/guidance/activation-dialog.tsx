'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle, Progress } from '@/components/ui';

/** Preference only, never evidence of a completed operational requirement. A scoped
 * key is supplied by the authenticated server entry, not inferred from the UI. */
export function ActivationDialog({ scope, step, total, title, children, automatic = true }: {
  scope: string; step: number; total: number; title: string; children: ReactNode; automatic?: boolean;
}) {
  const t = useTranslations();
  const format = useFormatter();
  const [open, setOpen] = useState(false);
  const key = 'tentaship:ugs:v1:paused:' + scope;
  useEffect(() => {
    try { setOpen(automatic && localStorage.getItem(key) !== '1'); }
    catch { setOpen(false); }
  }, [automatic, key]);
  function change(value: boolean) {
    setOpen(value);
    try { if (value) localStorage.removeItem(key); else localStorage.setItem(key, '1'); } catch { /* preference unavailable */ }
  }
  return (
    <>
      <Button type="button" variant="outline" onClick={() => change(true)}>{t('loyalty.programmes.actions.resume')}</Button>
      <Dialog open={open} onOpenChange={change}>
        <DialogContent data-testid="ugs-activation-dialog" className="max-w-[min(36rem,calc(100vw-2rem))] space-y-4">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{t('landing.lp.live.step') + ' ' + format.number(step) + ' / ' + format.number(total)}</DialogDescription>
          <Progress value={step / total * 100} />
          {children}
          <Button type="button" variant="ghost" onClick={() => change(false)}>{t('common.actions.close')}</Button>
        </DialogContent>
      </Dialog>
    </>
  );
}
