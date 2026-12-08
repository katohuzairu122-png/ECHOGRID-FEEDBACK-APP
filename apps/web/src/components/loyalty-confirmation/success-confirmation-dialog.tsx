'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';

export type SuccessConfirmationKind = 'rewarded' | 'redeemed';

/**
 * REWARD-NOTIFY-01: the one success confirmation for a completed loyalty operation. Render it ONLY from a state the
 * server has already persisted (a thrown or refused action never reaches it). `cardPending` is true only when the
 * write committed but the fresh card could not be loaded; the wording then says so instead of claiming the card is current.
 * `outcome` is the identity of the server result: a new result reopens the dialog, Done closes it for that result only.
 */
export function SuccessConfirmationDialog({
  kind,
  cardPending = false,
  outcome,
  onDone,
}: {
  kind: SuccessConfirmationKind;
  cardPending?: boolean;
  outcome: unknown;
  onDone?: () => void;
}) {
  const t = useTranslations('loyalty.staff.confirmation');
  const [dismissed, setDismissed] = useState<unknown>(null);
  const done = () => {
    setDismissed(outcome);
    onDone?.();
  };
  return (
    <Dialog
      open={dismissed !== outcome}
      onOpenChange={(next) => {
        if (!next) done();
      }}
    >
      <DialogContent className="max-w-xs rounded-2xl text-center" data-testid="success-confirmation">
        <span
          aria-hidden="true"
          className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-brand-50 text-brand-700"
        >
          <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        </span>
        <DialogTitle>{t(kind)}</DialogTitle>
        <DialogDescription>{cardPending ? t('cardPending') : t('cardUpdated')}</DialogDescription>
        <Button type="button" className="mt-5 min-h-11 w-full" onClick={done} data-testid="success-confirmation-done">
          {t('done')}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
