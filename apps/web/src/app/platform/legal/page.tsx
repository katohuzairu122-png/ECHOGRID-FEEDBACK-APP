import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Badge } from '@/components/ui';
import { ApiError, apiFetch } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { LEGAL_DOCUMENTS } from '@/lib/legal/legal-center';
import { LEGAL_ADMIN_PATH, STATUS_LABEL, canAdministerLegal, latestPerGroup, type LegalRegistryEntry } from '@/lib/legal/legal-admin';

export default async function LegalAdministrationPage() {
  if (!canAdministerLegal(await getCurrentUser())) notFound();
  let registry: LegalRegistryEntry[] | undefined;
  try {
    registry = await apiFetch<LegalRegistryEntry[]>('/platform/legal/documents', { cache: 'no-store' });
  } catch (error) {
    rethrowControlFlow(error);
    if (error instanceof ApiError && [401, 403, 404].includes(error.status)) notFound();
  }
  type Preview = { status: string; locale: string; version: string; documents: { slug: string; title: string; body: string }[] };
  let preview: Preview | undefined;
  try {
    preview = await apiFetch<Preview>('/platform/legal/prelaunch-preview', { cache: 'no-store' });
  } catch (error) {
    rethrowControlFlow(error);
    if (error instanceof ApiError && [401, 403].includes(error.status)) notFound();
  }
  const [t, ui] = await Promise.all([getTranslations('legal.docs'), getTranslations('platform.legalAdmin')]);
  return (
    <div className="space-y-5">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold">{ui('heading')}</h1>
        <p className="max-w-3xl text-sm text-neutral-700">
          Authoring, review, approval and publication of the fourteen fixed legal documents. Drafts are never public. A recorded internal approval is not independent legal-counsel review, and publishing a real legal agreement needs independent legal approval and the Owner’s authorization.
        </p>
      </header>
      <section aria-labelledby="prelaunch-heading" className="space-y-3 rounded-xl border border-neutral-300 p-4">
        <h2 id="prelaunch-heading" className="text-lg font-semibold">Internal legal preview</h2>
        <p className="text-sm"><Link className="underline" href={`${LEGAL_ADMIN_PATH}/localization`}>Language selection, translation-error reports, version comparison status, acceptance monitoring and audit history</Link></p>
        <p className="text-sm">Provisional English development documents. Not public terms, not effective agreements, and not a record of legal approval.</p>
        {preview?.status !== 'internal_preview' || !Array.isArray(preview.documents) ? <p role="status">Internal preview unavailable.</p> : (
          <>
            <p className="text-sm">{preview.version} · {preview.locale}</p>
            {preview.documents.map((doc) => (
              <details key={doc.slug} className="rounded-md border border-neutral-300 p-3">
                <summary className="cursor-pointer font-medium">{doc.title}</summary>
                <div lang="en" dir="ltr" className="mt-3 whitespace-pre-wrap break-words text-sm">{doc.body}</div>
                <Link className="mt-3 inline-block underline" href={`${LEGAL_ADMIN_PATH}/${doc.slug}`}>Manage document versions</Link>
              </details>
            ))}
          </>
        )}
      </section>
      {registry === undefined ? <p role="alert">{ui('registryLoadError')}</p> : (
        <ul className="grid gap-3 md:grid-cols-2" aria-label={ui('documentList')}>
          {LEGAL_DOCUMENTS.map((doc) => {
            const entry = registry.find((e) => e.slug === doc.slug);
            const groups = latestPerGroup(entry?.versions ?? []);
            return (
              <li key={doc.slug} className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
                <Link href={`${LEGAL_ADMIN_PATH}/${doc.slug}`} className="text-base font-semibold text-brand-700 underline">{t(doc.key)}</Link>
                <p className="mt-0.5 break-all text-xs text-neutral-600">{doc.slug}</p>
                {groups.length === 0 ? <p className="mt-3 text-sm text-neutral-700">No version yet. The public page shows “not yet available”.</p> : (
                  <ul className="mt-3 space-y-1.5">
                    {groups.map((v) => (
                      <li key={v.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                        <Link href={`${LEGAL_ADMIN_PATH}/versions/${v.id}`} className="underline">{v.locale} · {v.jurisdiction} · v{v.versionNo}</Link>
                        <Badge variant={v.status === 'published' ? 'accent' : 'neutral'}>{STATUS_LABEL[v.status]}</Badge>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
