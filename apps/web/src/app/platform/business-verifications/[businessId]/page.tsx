import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ApiError, apiFetch } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import { VERIFICATION_REASON_CODES, transitionTarget, VERIFICATION_DECISIONS, type VerificationState } from '@echo-grid-feedback/shared-types';
import { VerificationDecisionForm } from './verification-decision-form';

export const dynamic = 'force-dynamic';

type Detail = {
  business: { id: string; name: string; legalName: string | null };
  status: { state: VerificationState; version: number; expiresAt: string | null; reviewDueAt: string | null };
  declared: { entityType: string | null; countryCode: string | null };
  requiredDocuments: string[] | null;
  evidence: { id: string; documentType: string; status: string; contentType: string; byteSize: number; createdAt: string }[];
  events: { id: string; decision: string; previousState: string; newState: string; actorKind: string; reasonCode: string | null; reasonNote: string | null; createdAt: string }[];
};

const ADMIN_DECISIONS = VERIFICATION_DECISIONS.filter((d) => d !== 'submit' && d !== 'expire');

export default async function BusinessVerificationReviewPage({ params, searchParams }: { params: Promise<{ businessId: string }>; searchParams: Promise<{ updated?: string; error?: string }> }) {
  const [{ businessId }, query, user] = await Promise.all([params, searchParams, getCurrentUser()]);
  if (!user || user.platformRole !== 'admin') notFound();
  const t = await getTranslations('platform.verification');
  let detail: Detail;
  try {
    detail = await apiFetch<Detail>(`/platform/business-verifications/${businessId}`);
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 400)) notFound();
    throw error;
  }
  const options = ADMIN_DECISIONS.filter((d) => transitionTarget(detail.status.state, d) !== null).map((d) => ({ value: d, label: t(`decision.${d}`) }));
  const reasons = [{ value: '', label: t('reasonNone') }, ...VERIFICATION_REASON_CODES.map((r) => ({ value: r, label: t(`reason.${r}`) }))];
  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm"><Link href="/platform/business-verifications" className="underline underline-offset-4">{t('back')}</Link></p>
      <div>
        <h1 className="text-2xl font-semibold text-neutral-900">{detail.business.name}</h1>
        <p className="text-sm text-neutral-500">{t('currentState')}: <strong data-testid="verification-state">{t(`state.${detail.status.state}`)}</strong>
          {detail.status.expiresAt ? ` · ${t('expires')} ${detail.status.expiresAt.slice(0, 10)}` : ''}</p>
      </div>
      {query.updated ? <p role="status" className="text-sm text-emerald-700">{t('updated')}</p> : null}
      {query.error ? <p role="alert" className="text-sm text-red-700">{t('failed')}</p> : null}

      <section aria-labelledby="vd-evidence">
        <h2 id="vd-evidence" className="mb-2 text-lg font-semibold">{t('evidenceTitle')}</h2>
        <p className="mb-2 text-xs text-neutral-500">{t('evidenceNote')}</p>
        {detail.requiredDocuments ? <p className="mb-2 text-sm">{t('required')}: {detail.requiredDocuments.map((d) => t(`document.${d}`)).join(', ')}</p> : <p className="mb-2 text-sm text-neutral-600">{t('noSubmission')}</p>}
        <ul className="divide-y rounded-lg border bg-white">
          {detail.evidence.map((e) => (
            <li key={e.id} className="flex justify-between gap-3 p-3 text-sm"><span>{t(`document.${e.documentType}`)}</span><span className="text-neutral-500">{e.contentType} · {Math.ceil(e.byteSize / 1024)} KB · {e.status}</span></li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="vd-decide">
        <h2 id="vd-decide" className="mb-2 text-lg font-semibold">{t('decideTitle')}</h2>
        <VerificationDecisionForm businessId={businessId} version={detail.status.version} options={options} reasons={reasons}
          labels={{ decision: t('decisionLabel'), reason: t('reasonLabel'), note: t('noteLabel'), submit: t('submit'), confirm: t('confirm') }} />
        {options.length === 0 ? <p className="text-sm text-neutral-600">{t('noDecisions')}</p> : null}
      </section>

      <section aria-labelledby="vd-history">
        <h2 id="vd-history" className="mb-2 text-lg font-semibold">{t('historyTitle')}</h2>
        <ol className="divide-y rounded-lg border bg-white" data-testid="verification-history">
          {detail.events.map((e) => (
            <li key={e.id} className="p-3 text-sm">
              <span className="font-medium">{t(`decision.${e.decision}`)}</span> · {t(`state.${e.previousState}`)} → {t(`state.${e.newState}`)}
              <span className="text-neutral-500"> · {e.actorKind} · {e.createdAt.slice(0, 16).replace('T', ' ')}</span>
              {e.reasonCode ? <span className="block text-neutral-600">{t(`reason.${e.reasonCode}`)}{e.reasonNote ? `: ${e.reasonNote}` : ''}</span> : null}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
