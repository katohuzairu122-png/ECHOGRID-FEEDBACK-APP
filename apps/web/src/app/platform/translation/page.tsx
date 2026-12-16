import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { BATCH_2_DRAFT_LOCALES, TRANSLATION_CORRECTION_STATUSES } from '@echo-grid-feedback/shared-types';
import { Badge, Button, Label, Select } from '@/components/ui';
import { loadGovernance, requireTranslationGovernanceEnabled, type CorrectionList, type GovernanceOverview } from '@/lib/translation-governance';
import { CreateCorrectionForm } from './forms';
import { GovernanceTable } from './governance-table';

const PAGE = 25;
interface PageProps { searchParams: Promise<{ status?: string; locale?: string; offset?: string }> }
const pick = <T extends string>(list: readonly T[], v: string | undefined): T | undefined => list.find((x) => x === v);

/** PCC "Translation governance": the readiness of the 12 drafted languages (read-only, derived from recorded evidence) and the queue of proposed corrections. */
export default async function PlatformTranslationPage({ searchParams }: PageProps) {
  requireTranslationGovernanceEnabled();
  const [t, tq, tw] = await Promise.all([getTranslations('platform.console.translation'), getTranslations('platform.console.quality'), getTranslations('platform.console.workspaces')]);
  const sp = await searchParams;
  const status = pick(TRANSLATION_CORRECTION_STATUSES, sp.status); const locale = pick(BATCH_2_DRAFT_LOCALES, sp.locale);
  const offset = Math.max(0, Math.min(10000, Number(sp.offset) || 0));
  const query = new URLSearchParams({ ...(status ? { status } : {}), ...(locale ? { locale } : {}), limit: String(PAGE), offset: String(offset) });
  const [overview, list] = await Promise.all([loadGovernance<GovernanceOverview>('/platform/translation-governance/overview'), loadGovernance<CorrectionList>(`/platform/translation-governance/corrections?${query}`)]);
  const href = (o: number) => { const q = new URLSearchParams(query); q.set('offset', String(o)); return `/platform/translation?${q}`; };

  return (
    <div className="flex flex-col gap-6" data-testid="translation-governance">
      <div>
        <h1 className="text-2xl font-semibold text-neutral-900">{tw('translation')}</h1>
        <p className="text-sm text-neutral-700">{t('description')}</p>
      </div>
      {overview === null || list === null ? <p role="status" className="text-sm text-neutral-700">{tq('errUnavailable')}</p> : (
        <>
          <p className="text-sm text-neutral-800">{t('evidence', { ai: overview.evidence.aiValidationRecords, community: overview.evidence.communityReviewRecords })}</p>
          <GovernanceTable languages={overview.languages} />
          <CreateCorrectionForm />
          <h2 className="text-lg font-semibold text-neutral-900">{t('queueTitle')}</h2>
          <form method="get" className="flex flex-wrap items-end gap-3" aria-label={tq('apply')}>
            <div><Label htmlFor="f-status">{tq('filterStatus')}</Label>
              <Select id="f-status" name="status" defaultValue={status ?? ''}><option value="">{tq('filterAll')}</option>{TRANSLATION_CORRECTION_STATUSES.map((s) => <option key={s} value={s}>{t(`statuses.${s}`)}</option>)}</Select></div>
            <div><Label htmlFor="f-locale">{tq('filterLanguage')}</Label>
              <Select id="f-locale" name="locale" defaultValue={locale ?? ''}><option value="">{tq('filterAll')}</option>{BATCH_2_DRAFT_LOCALES.map((l) => <option key={l} value={l}>{l}</option>)}</Select></div>
            <Button type="submit">{tq('apply')}</Button>
          </form>
          {list.rows.length === 0 ? <p className="text-sm text-neutral-700">{t('empty')}</p> : (
            <ul className="flex flex-col gap-2">
              {list.rows.map((r) => (
                <li key={r.id} className="rounded-lg border border-neutral-300 bg-white p-3">
                  <Link href={`/platform/translation/${r.id}`} className="flex flex-wrap items-center gap-2 underline-offset-2 hover:underline">
                    <Badge variant="brand">{t(`statuses.${r.status}` as 'statuses.REPORTED')}</Badge>
                    <span dir="ltr" className="text-sm font-medium">{r.locale}</span>
                    <span dir="ltr" className="break-all text-sm text-neutral-700">{r.translationKey}</span>
                  </Link>
                </li>))}
            </ul>
          )}
          <nav className="flex gap-4 text-sm" aria-label={t('queueTitle')}>
            {offset > 0 && <Link href={href(Math.max(0, offset - PAGE))} className="underline">←</Link>}
            {list.hasMore && <Link href={href(offset + PAGE)} className="underline">→</Link>}
          </nav>
        </>
      )}
    </div>
  );
}
