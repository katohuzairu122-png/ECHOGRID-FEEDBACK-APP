import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ApiError, apiFetch } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { canModerate, moderationPath } from '../moderation';
import { DecisionForm } from './decision-form';

export interface CampaignQueueRow { id: string; audience: 'community' | 'network'; template: string | null; createdAt: string; approvals: number; screening: string | null }

/** TCSA-09D review queue. Visible only to a platform administrator (not impersonating); the API re-checks role and `network:moderate` on every call and answers 404 while the control is off. */
export default async function CampaignReviewPage() {
  if (!canModerate(await getCurrentUser())) notFound();
  let rows: CampaignQueueRow[] | null = null;
  try {
    rows = await apiFetch<CampaignQueueRow[]>('/platform/tcsa-reviews/queue', { cache: 'no-store' });
  } catch (error) {
    rethrowControlFlow(error);
    if (error instanceof ApiError && [401, 403, 404].includes(error.status)) notFound();
  }
  const t = await getTranslations('platform.communityModeration');
  const c = await getTranslations('platform.communityModeration.campaigns');
  return (
    <section className="min-w-0 space-y-4">
      <Link className="underline" href={moderationPath}>{t('back')}</Link>
      <h1 className="text-xl font-semibold">{c('link')}</h1>
      <p className="text-sm text-neutral-700">{c('intro')}</p>
      {rows === null ? <p role="alert">{c('error')}</p> : rows.length === 0 ? <p>{c('empty')}</p> : (
        <div className="overflow-x-auto rounded-xl border border-neutral-200">
          <table className="w-full text-start text-sm">
            <thead><tr>{[c('audience'), c('screening'), c('approvals'), c('reason')].map((h) => <th key={h} scope="col" className="p-3 text-start">{h}</th>)}</tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} data-testid={`campaign-${r.id}`} className="border-t border-neutral-200 align-top">
                  <td className="p-3">{c(r.audience)}</td>
                  <td className="p-3">{r.screening === 'eligible' || r.screening === 'review_required' ? c(r.screening) : '—'}</td>
                  <td className="p-3">{r.approvals} / 2</td>
                  <td className="p-3"><DecisionForm id={r.id} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
