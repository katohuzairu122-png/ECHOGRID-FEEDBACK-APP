'use client';

import { useActionState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { MAX_POINTS_ADJUSTMENT } from '@echo-grid-feedback/shared-types';
import { Button } from '@/components/ui';
import { grantWelcomeGift, type WelcomeGiftState } from './welcome-gift-action';

const initial: WelcomeGiftState = {};
export function WelcomeGiftForm({ businessId, eventId, giftPoints, canGift }: { businessId: string; eventId: string; giftPoints: number | null; canGift: boolean }) {
  const t = useTranslations('notifications.staff.welcomeGift');
  const format = useFormatter();
  const [state, submit, pending] = useActionState(grantWelcomeGift.bind(null, businessId, eventId), initial);
  const committed = giftPoints ?? state.points;
  if (committed !== undefined) return <p role="status" className="text-sm font-medium">{t('given', { points: format.number(committed) })}</p>;
  if (state.error === 'alreadyGiven') return <p role="status" className="text-sm">{t('errors.alreadyGiven')}</p>;
  if (!canGift) return null;
  return (
    <details className="rounded-lg border border-current/15 p-2">
      <summary className="cursor-pointer text-sm font-medium">{t('title')}</summary>
      <form action={submit} className="mt-2 flex flex-col gap-2">
        <label className="flex flex-col gap-1 text-sm">
          {t('points')}
          <input name="points" type="number" min={1} max={MAX_POINTS_ADJUSTMENT} step={1} required disabled={pending} className="w-full rounded border border-current/20 bg-transparent px-2 py-1" />
        </label>
        <p className="text-xs">{t('help')}</p>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="confirm" value="yes" required disabled={pending} />{t('confirm')}</label>
        <Button type="submit" size="sm" disabled={pending}>{pending ? t('sending') : t('send')}</Button>
        {state.error && <p role="alert" className="text-sm text-danger">{t('errors.' + state.error)}</p>}
      </form>
    </details>
  );
}
