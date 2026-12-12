'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { previewScreeningAction } from '@/lib/actions/business-posts';
import { SCREENING_DEBOUNCE_MS, viewScreening, type ScreeningPreviewState } from '@/lib/community-screening-view';

const STATUS_VARIANT = { passed: 'success', needs_correction: 'danger', review_required: 'warning', checking: 'neutral' } as const;
const STATUS_MARK = { passed: '✓', needs_correction: '!', review_required: '•', checking: '…' } as const;

/**
 * COMMUNITY-SCREEN-01C: the live Community Rules Checker beside the composer, in the style of a password-strength checklist. Every result comes from
 * the server (read-only preview, nothing stored); this component computes no verdict and cannot submit, approve or publish. While the control is
 * closed it renders nothing. If the check fails or times out it says so and never shows a pass. Manual platform approval is unchanged.
 */
export function CommunityRulesChecklist({ title, body, linkUrl, contentLocale, imageAssetId, maxChars }: {
  title?: string; body: string; linkUrl: string; contentLocale: string; imageAssetId: string | null; maxChars: number;
}) {
  const t = useTranslations('businessCommunity.posts.screening');
  const tPost = useTranslations('businessCommunity.posts');
  const [answer, setAnswer] = useState<ScreeningPreviewState | null>(null);
  const [busy, setBusy] = useState(true);
  const sequence = useRef(0);

  useEffect(() => {
    const mine = ++sequence.current;
    setBusy(true);
    const timer = setTimeout(() => {
      previewScreeningAction({ title, body, linkUrl, contentLocale, imageAssetId })
        .then((next) => { if (mine === sequence.current) { setAnswer(next); setBusy(false); } })
        .catch(() => { if (mine === sequence.current) { setAnswer({ state: 'unavailable' }); setBusy(false); } });
    }, SCREENING_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [title, body, linkUrl, contentLocale, imageAssetId]);

  if (answer === null || answer.state === 'closed') return null;

  if (answer.state === 'unavailable') {
    return (
      <section aria-labelledby="rules-check-title" className="rounded-md border border-neutral-200 p-3" data-testid="rules-checker" data-state="unavailable">
        <h4 id="rules-check-title" className="text-sm font-semibold">{t('title')}</h4>
        <p role="status" className="mt-1 text-xs text-neutral-700">{t('unavailable')}</p>
      </section>
    );
  }

  const view = viewScreening(answer.result);
  const verdictText = busy ? t('working') : t(`verdict.${view.verdict}`, { count: view.corrections });
  return (
    <section aria-labelledby="rules-check-title" aria-busy={busy} className="space-y-2 rounded-md border border-neutral-200 p-3" data-testid="rules-checker" data-state="ready" data-verdict={view.verdict}>
      <h4 id="rules-check-title" className="text-sm font-semibold">{t('title')}</h4>
      <p className="text-xs text-neutral-600">{t('intro')}</p>
      <Progress value={view.percent} label={t('progress', { passed: view.passed, total: view.total })} />
      <p role="status" aria-live="polite" className="text-sm font-medium" data-testid="rules-checker-verdict">{verdictText}</p>
      {!busy && view.verdict === 'eligible' ? <Badge variant="success" data-testid="rules-checker-ready">{tPost('states.ready')}</Badge> : null}
      <ul className="space-y-1.5" aria-label={t('title')}>
        {view.checks.map((check) => (
          <li key={check.id} className="flex flex-wrap items-start gap-2 text-sm" data-testid="rules-check" data-check={check.id} data-status={check.status}>
            <Badge variant={STATUS_VARIANT[check.status]}><span aria-hidden="true">{STATUS_MARK[check.status]} </span>{t(`statuses.${check.status}`)}</Badge>
            <span className="font-medium">{t(`checks.${check.id}`)}</span>
            {check.status !== 'passed' && check.reasonCode ? (
              <span className="basis-full text-xs text-neutral-700 ps-1">{t(`reasons.${check.reasonCode}`, { max: maxChars })}</span>
            ) : null}
          </li>
        ))}
      </ul>
      <p className="text-xs text-neutral-600">{t('footnote')}</p>
    </section>
  );
}
