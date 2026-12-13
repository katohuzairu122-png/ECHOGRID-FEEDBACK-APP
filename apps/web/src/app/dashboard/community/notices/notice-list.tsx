'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { appealNoticeAction, type AppealState } from '@/lib/actions/business-notices';
import { APPEAL_MAX, appealView, type BusinessNotice } from '@/lib/business-notices-view';

const EMPTY: AppealState = {};
const REASON_KEYS = ['hate_or_harassment', 'threats', 'sexual_content', 'illegal_goods_services', 'fraud_or_scam', 'impersonation', 'personal_data', 'misleading_claim', 'competitor_disparagement', 'unsafe_link', 'spam_or_duplicate'];

function AppealForm({ id, onClose }: { id: string; onClose: () => void }) {
  const t = useTranslations('businessCommunity.moderation.appeal');
  const router = useRouter();
  const [state, action, pending] = useActionState(appealNoticeAction, EMPTY);
  const handled = useRef<AppealState | null>(null);
  useEffect(() => {
    if (state.ok && handled.current !== state) { handled.current = state; router.refresh(); onClose(); }
  }, [state, router, onClose]);
  const errorKey = state.error === 'already' ? 'errAlready' : state.error === 'invalid' ? 'errInvalid' : state.error === 'expired' ? 'expired' : state.error === 'forbidden' ? 'notAvailable' : 'errFailed';
  return (
    <form action={action} className="mt-2 space-y-2" data-testid="appeal-form">
      <input type="hidden" name="id" value={id} />
      <Label htmlFor={`appeal-${id}`}>{t('statementLabel')}</Label>
      <Textarea id={`appeal-${id}`} name="statement" required maxLength={APPEAL_MAX} rows={4} disabled={pending} aria-describedby={`appeal-help-${id}`} />
      <p id={`appeal-help-${id}`} className="text-xs text-neutral-600">{t('help')}</p>
      {state.error ? <p role="alert" className="text-sm text-danger" data-testid="appeal-error">{t(errorKey)}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className="min-h-11" disabled={pending}>{t('submit')}</Button>
        <Button type="button" variant="outline" className="min-h-11" disabled={pending} onClick={onClose}>{t('cancel')}</Button>
      </div>
    </form>
  );
}

/** Notices with their statement of reasons and appeal state. All decisions come from the server; this only presents them. */
export function NoticeList({ notices, now, dates }: { notices: BusinessNotice[]; now: number; dates: Record<string, { created: string; deadline: string }> }) {
  const t = useTranslations('businessCommunity.moderation');
  const tAppeal = useTranslations('businessCommunity.moderation.appeal');
  const tReasons = useTranslations('businessCommunity.posts.reasons');
  const tm = useTranslations('loyalty.richEditor.moderation');
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <ul className="space-y-3" aria-label={t('title')} data-testid="community-notices">
      {notices.map((n) => {
        const view = appealView(n, now);
        const effect = n.effectCode === 'post_removed_after_report' ? 'post_removed' : n.effectCode;
        const rule = n.reasonCode && REASON_KEYS.includes(n.reasonCode) ? tReasons(n.reasonCode as 'spam_or_duplicate') : null;
        return (
          <li key={n.id} className="rounded-md border border-neutral-200 p-3 text-sm" data-testid="community-notice" data-kind={n.kind} data-appeal={view}>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={n.kind === 'reinstatement' || n.effectCode === 'appeal_overturned' || n.effectCode === 'appeal_overturned_post_restored' ? 'success' : 'warning'}>{t(`kinds.${n.kind}`)}</Badge>
              <time dateTime={n.createdAt} className="text-xs text-neutral-600">{t('fields.date')}: {dates[n.id]?.created}</time>
            </div>
            <dl className="mt-2 space-y-1">
              <div><dt className="inline font-medium">{t('fields.action')}: </dt><dd className="inline">{t(`effects.${effect}`)}</dd></div>
              {rule ? <div><dt className="inline font-medium">{t('fields.rule')}: </dt><dd className="inline">{rule}</dd></div> : null}
              <div><dt className="inline font-medium">{t('fields.statement')}: </dt><dd className="inline">{t(`effects.${effect}`)} {n.automatedChecksContributed ? t('fields.automatedYes') : t('fields.automatedNo')}</dd></div>
            </dl>
            {/* MEDIA-FINAL-01B (MEDIA-D5): what the business can do next, per decision. Guidance only: nothing here reinstates anything or overrides a restriction. */}
            <div className="mt-2 rounded-md bg-neutral-50 p-2" data-testid="notice-guidance">
              <p className="font-medium">{tm('nextTitle')}</p>
              <p>{tm(`next.${effect}`)}</p>
              {n.postHandle && (effect === 'revision_rejected' || effect === 'post_removed') ? <Link href={`/dashboard/community/posts#post-${n.postHandle}`} className="mt-1 inline-block font-medium underline underline-offset-4">{tm('viewPost')}</Link> : null}
            </div>
            {/* The appeal's progress: decision, then appeal received, then the final decision. Derived only from what the server returned. */}
            {view !== 'none' ? (
              <ol className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-label={tm('trackLabel')} data-testid="appeal-track" data-step={view === 'decided' ? 'final' : view === 'pending' ? 'appeal' : 'decision'}>
                <li className="font-medium">{tm('stepDecision')}</li>
                <li className={view === 'pending' || view === 'decided' ? 'font-medium' : 'text-neutral-500'} aria-current={view === 'pending' ? 'step' : undefined}>{tm('stepAppeal')}</li>
                <li className={view === 'decided' ? 'font-medium' : 'text-neutral-500'} aria-current={view === 'decided' ? 'step' : undefined}>{tm('stepFinal')}</li>
              </ol>
            ) : null}
            <div className="mt-2" data-testid="notice-appeal">
              {view === 'decided' && n.appealOutcome ? <p role="status">{tAppeal(n.appealOutcome)}</p> : null}
              {view === 'pending' ? <p role="status">{tAppeal('pending')}</p> : null}
              {view === 'expired' ? <p>{tAppeal('expired')}</p> : null}
              {view === 'none' ? <p className="text-xs text-neutral-600">{tAppeal('notAvailable')}</p> : null}
              {view === 'available' ? (
                <>
                  <p>{tAppeal('available', { date: dates[n.id]?.deadline ?? '' })}</p>
                  {openId === n.id ? (
                    <AppealForm id={n.id} onClose={() => setOpenId(null)} />
                  ) : (
                    <Button type="button" variant="outline" className="mt-1 min-h-11" onClick={() => setOpenId(n.id)}>{tAppeal('open')}</Button>
                  )}
                </>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
