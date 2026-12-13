import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Badge } from '@/components/ui';
import { ApiError, apiFetch } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { findLegalDocument } from '@/lib/legal/legal-center';
import { LEGAL_ADMIN_PATH, STATUS_LABEL, canAdministerLegal, parseDocumentSlug, translationStage, type LegalAdminVersion } from '@/lib/legal/legal-admin';
import { CreateDraftForm } from '../legal-forms';

export default async function LegalDocumentAdminPage({ params }: Readonly<{ params: Promise<{ slug: string }> }>) {
  if (!canAdministerLegal(await getCurrentUser())) notFound();
  const slug = parseDocumentSlug((await params).slug);
  const doc = slug ? findLegalDocument(slug) : undefined;
  if (!slug || !doc) notFound();
  let versions: LegalAdminVersion[] | undefined;
  try {
    versions = await apiFetch<LegalAdminVersion[]>(`/platform/legal/documents/${slug}/versions`, { cache: 'no-store' });
  } catch (error) {
    rethrowControlFlow(error);
    if (error instanceof ApiError && [401, 403, 404].includes(error.status)) notFound();
  }
  const [t, ui] = await Promise.all([getTranslations('legal.docs'), getTranslations('platform.legalAdmin')]);
  const title = t(doc.key);
  const open = (versions ?? []).filter((v) => ['draft', 'in_review', 'approved'].includes(v.status));
  return (
    <div className="space-y-6">
      <p><Link href={LEGAL_ADMIN_PATH} className="text-sm underline"><span aria-hidden className="inline-block rtl:rotate-180">←</span>{' '}{ui('heading')}</Link></p>
      <header><h1 className="text-2xl font-semibold">{title}</h1><p className="break-all text-xs text-neutral-600">{slug}</p></header>
      <section aria-labelledby="versions-title" className="space-y-3">
        <h2 id="versions-title" className="text-lg font-semibold">{ui('versions')}</h2>
        {versions === undefined ? <p role="alert">Versions could not be loaded. Reload the page to retry.</p>
          : versions.length === 0 ? <p className="text-sm text-neutral-700">No version has been created. The public page shows “not yet available”.</p> : (
          <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-white">
            <table className="w-full min-w-[34rem] text-start text-sm">
              <caption className="sr-only">Versions of {title}</caption>
              <thead><tr className="border-b border-neutral-200 text-start"><th scope="col" className="p-2 text-start">{ui('language')}</th><th scope="col" className="p-2 text-start">{ui('jurisdiction')}</th><th scope="col" className="p-2 text-start">{ui('version')}</th><th scope="col" className="p-2 text-start">{ui('status')}</th><th scope="col" className="p-2 text-start">{ui('translation')}</th><th scope="col" className="p-2 text-start">{ui('effective')}</th></tr></thead>
              <tbody>
                {versions.map((v) => (
                  <tr key={v.id} className="border-b border-neutral-100 last:border-0">
                    <td className="p-2">{v.locale}</td><td className="p-2">{v.jurisdiction}</td>
                    <td className="p-2"><Link className="underline" href={`${LEGAL_ADMIN_PATH}/versions/${v.id}`}>v{v.versionNo}</Link></td>
                    <td className="p-2"><Badge variant={v.status === 'published' ? 'accent' : 'neutral'}>{STATUS_LABEL[v.status]}</Badge></td>
                    <td className="p-2">{translationStage(v)}</td><td className="p-2">{v.effectiveDate ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section aria-labelledby="new-title" className="space-y-3 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm sm:p-5">
        <h2 id="new-title" className="text-lg font-semibold">{ui('newDraft')}</h2>
        <p className="text-sm text-neutral-700">Only one unpublished version can exist for a language and jurisdiction{open.length ? ` (currently ${open.length} open)` : ''}. A draft is never visible to the public.</p>
        <CreateDraftForm slug={slug} documentTitle={title} />
      </section>
    </div>
  );
}
