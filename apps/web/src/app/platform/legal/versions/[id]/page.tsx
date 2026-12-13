import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Badge } from '@/components/ui';
import { LegalTextBlocks } from '@/components/legal-center/legal-text-blocks';
import { ApiError, apiFetch } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { LEGAL_DOCUMENTS, parseLegalText } from '@/lib/legal/legal-center';
import {
  LEGAL_ADMIN_PATH, STATUS_LABEL, canAdministerLegal, describeEventDetails, parseVersionId, planActions, translationStage,
  type LegalAdminVersion, type LegalAuditEvent,
} from '@/lib/legal/legal-admin';
import { ApprovePanel, DraftEditor, PublishPanel, ReturnPanel, SubmitPanel, TranslationPanel } from '../../legal-forms';

const short = (id: string | null) => (id ? id.slice(0, 8) : '—');
const when = (iso: string | null) => (iso ? new Date(iso).toISOString().replace('T', ' ').slice(0, 19) + ' UTC' : '—');

export default async function LegalVersionPage({ params }: Readonly<{ params: Promise<{ id: string }> }>) {
  const user = await getCurrentUser();
  if (!canAdministerLegal(user)) notFound();
  const id = parseVersionId((await params).id);
  if (!id) notFound();
  let version: LegalAdminVersion; let events: LegalAuditEvent[];
  try {
    [version, events] = await Promise.all([
      apiFetch<LegalAdminVersion>(`/platform/legal/versions/${id}`, { cache: 'no-store' }),
      apiFetch<LegalAuditEvent[]>(`/platform/legal/versions/${id}/events`, { cache: 'no-store' }),
    ]);
  } catch (error) {
    rethrowControlFlow(error);
    if (error instanceof ApiError && [401, 403, 404].includes(error.status)) notFound();
    throw error;
  }
  const [t, ui] = await Promise.all([getTranslations('legal.docs'), getTranslations('platform.legalAdmin')]);
  const slug = version.slug;
  const key = LEGAL_DOCUMENTS.find((d) => d.slug === slug)?.key;
  const documentTitle = key ? t(key) : version.title;
  const plan = planActions(version, user!.id);
  const { blocks } = parseLegalText(version.body);
  return (
    <div className="space-y-6">
      <p><Link href={slug ? `${LEGAL_ADMIN_PATH}/${slug}` : LEGAL_ADMIN_PATH} className="text-sm underline">← {documentTitle}</Link></p>
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold">{version.title}</h1>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Badge variant={version.status === 'published' ? 'accent' : 'neutral'}>{STATUS_LABEL[version.status]}</Badge>
          <span>{documentTitle} · v{version.versionNo} · {version.locale} · {version.jurisdiction}</span>
        </div>
        <p className="text-sm text-neutral-700"><strong>{translationStage(version)}</strong>{version.locale !== 'en' ? ` · translation approval: ${version.translationStatus.replace('_', ' ')}` : ''}</p>
        {version.status !== 'published' && version.status !== 'superseded'
          ? <p role="note" className="rounded-md border-2 border-amber-500 bg-amber-50 p-3 text-sm font-semibold text-amber-900">UNPUBLISHED — this version is not visible to the public.</p> : null}
      </header>

      <ol aria-label={ui('lifecycle')} className="flex flex-wrap gap-2 text-xs">
        {(['draft', 'in_review', 'approved', 'published', 'superseded'] as const).map((s) => (
          <li key={s} aria-current={version.status === s ? 'step' : undefined} className={`rounded-full border px-3 py-1 ${version.status === s ? 'border-brand-700 bg-brand-50 font-semibold text-brand-700' : 'border-neutral-300 text-neutral-600'}`}>{STATUS_LABEL[s]}</li>
        ))}
      </ol>

      {plan.notices.map((n) => <p key={n} role="note" className="text-sm text-neutral-700">{n}</p>)}

      {plan.actions.includes('edit') ? <DraftEditor key={`${version.id}:${version.updatedAt}`} version={version} /> : (
        <section aria-labelledby="text-title" className="space-y-3">
          <h2 id="text-title" className="text-base font-semibold">{ui('versionText')}</h2>
          <article className="rounded-xl border border-neutral-200 bg-white p-4 sm:p-5">
            <div lang={version.locale} dir={version.locale === 'ar' ? 'rtl' : 'ltr'} className="max-w-[72ch] space-y-4 text-base leading-7 text-neutral-800"><LegalTextBlocks blocks={blocks} /></div>
          </article>
          <p className="break-all text-xs text-neutral-600">Content digest (SHA-256): {version.contentDigest}</p>
        </section>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {plan.actions.includes('submit') ? <SubmitPanel id={version.id} /> : null}
        {plan.actions.includes('return') ? <ReturnPanel id={version.id} /> : null}
        {plan.actions.includes('approve') ? <ApprovePanel version={version} /> : null}
        {plan.translationStatuses.length > 0 ? <TranslationPanel key={version.translationStatus} version={version} allowed={plan.translationStatuses} /> : null}
        {plan.actions.includes('publish') ? <PublishPanel version={version} documentTitle={documentTitle} blockers={plan.publishBlockers} /> : null}
      </div>

      {version.approvedAt || version.publishedAt ? (
        <section aria-labelledby="approval-title" className="space-y-2 rounded-xl border border-neutral-200 bg-white p-4 text-sm">
          <h2 id="approval-title" className="text-base font-semibold">{ui('approvalRecord')}</h2>
          {version.approvedAt ? <p>Internal approval recorded {when(version.approvedAt)} by administrator {short(version.approvedBy)}. <strong>This is not proof of independent legal-counsel review.</strong></p> : null}
          <p>External legal-review reference (entered by the approver, not verified by the system): {version.legalReviewReference ?? 'none recorded'}</p>
          {version.publishedAt ? <p>Published {when(version.publishedAt)} by administrator {short(version.publishedBy)}; effective {version.effectiveDate ?? '—'}.</p> : null}
        </section>
      ) : null}

      <section aria-labelledby="audit-title" className="space-y-2">
        <h2 id="audit-title" className="text-base font-semibold">{ui('auditHistory')}</h2>
        <p className="text-xs text-neutral-600">Append-only: entries cannot be edited or deleted.</p>
        <ol className="space-y-2">
          {events.map((e) => (
            <li key={e.id} className="rounded-md border border-neutral-200 bg-white p-3 text-sm">
              <p><strong>{e.event.replaceAll('_', ' ')}</strong> · {when(e.createdAt)} · administrator {short(e.actorUserId)}</p>
              {describeEventDetails(e.details) ? <p className="break-words text-neutral-700">{describeEventDetails(e.details)}</p> : null}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
