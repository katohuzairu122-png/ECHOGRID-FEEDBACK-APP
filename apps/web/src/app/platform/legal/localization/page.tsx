import Link from 'next/link';
import { notFound } from 'next/navigation';
import { INTENDED_UI_LOCALES } from '@echo-grid-feedback/shared-types';
import { ApiError, apiFetch } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { LEGAL_ADMIN_PATH, canAdministerLegal } from '@/lib/legal/legal-admin';
import { DecideReportForm, TranslationReportForm } from './report-forms';

/**
 * MASTER-03B/03D: localization preview, translation-error reporting and legal administration views. Read-only against legal records: the only write is a
 * translation-error report. Machine-assisted drafts are never presented as certified, and the English text stays authoritative.
 */
type Preview = { status: string; locale: string; direction: 'ltr' | 'rtl'; provenance: string; professionallyCertified: boolean; version: string; documents: { slug: string; title: string; body: string }[] };
type Overview = {
  previewLocales: { locale: string; available: boolean; provenance: string }[];
  documents: { slug: string; versions: { id: string; locale: string; jurisdiction: string; versionNo: number; status: string; translationStatus: string; publishedAt: string | null }[]; openTranslationReports: number }[];
  acceptance: { businessAgreement: { versionNo: number; locale: string; n: number }[]; communityMembership: { consentVersion: string; status: string; n: number }[]; currentCommunityTerms: { version: string; createdAt: string } | null };
};
type Report = { id: string; slug: string; locale: string; sectionNo: number | null; issue: string; suggestedText: string | null; status: string; createdAt: string; handledAt: string | null; handlerNote: string | null };
type AuditRow = { id: string; action: string; entityType: string; entityId: string | null; createdAt: string };

async function load<T>(path: string): Promise<T | undefined> {
  try {
    return await apiFetch<T>(path, { cache: 'no-store' });
  } catch (error) {
    rethrowControlFlow(error);
    if (error instanceof ApiError && [401, 403, 404].includes(error.status)) notFound();
    return undefined;
  }
}

export default async function LegalLocalizationPage({ searchParams }: Readonly<{ searchParams: Promise<{ locale?: string }> }>) {
  if (!canAdministerLegal(await getCurrentUser())) notFound();
  const requested = (await searchParams).locale;
  const locale = INTENDED_UI_LOCALES.find((l) => l === requested) ?? 'en';
  const [overview, preview, reports, audit] = await Promise.all([
    load<Overview>('/platform/legal/overview'),
    load<Preview>(`/platform/legal/prelaunch-preview?locale=${locale}`),
    load<Report[]>('/platform/legal/translation-reports'),
    load<AuditRow[]>('/platform/legal/audit-history'),
  ]);
  const slugs = (preview?.documents ?? []).map((d) => ({ slug: d.slug, title: d.title }));
  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <p><Link href={LEGAL_ADMIN_PATH} className="text-sm underline">Back to Legal Center</Link></p>
        <h1 className="text-2xl font-semibold">Legal localization and administration</h1>
        <p className="max-w-3xl text-sm text-neutral-700">
          Provisional internal previews of the fourteen legal documents. English is authoritative. Every other language is an AI-assisted draft: it is not professionally certified, has not been legally reviewed and is never presented to customers as an agreement.
        </p>
      </header>

      <section aria-labelledby="lang-heading" className="space-y-3 rounded-xl border border-neutral-300 p-4">
        <h2 id="lang-heading" className="text-lg font-semibold">Language</h2>
        <nav aria-label="Preview language"><ul className="flex flex-wrap gap-2">
          {(overview?.previewLocales ?? INTENDED_UI_LOCALES.map((l) => ({ locale: l, available: true, provenance: l === 'en' ? 'authoritative_source' : 'machine_assisted_draft' }))).map((l) => (
            <li key={l.locale}>
              <Link href={`${LEGAL_ADMIN_PATH}/localization?locale=${l.locale}`} aria-current={l.locale === locale ? 'page' : undefined}
                className={`inline-block rounded-md border px-2.5 py-1 text-sm ${l.locale === locale ? 'border-brand-600 bg-brand-50 font-semibold' : 'border-neutral-300'}`}>{l.locale}{l.available ? '' : ' (unavailable)'}</Link>
            </li>
          ))}
        </ul></nav>
        {preview?.status !== 'internal_preview' ? <p role="status">This language has no provisional localization yet.</p> : (
          <>
            <p className="text-sm" role="note">
              {preview.version} · {preview.locale} · {preview.provenance === 'authoritative_source' ? 'Authoritative English source' : 'Machine-assisted draft. Not professionally certified. No human linguistic or legal review is represented.'}
              {preview.direction === 'rtl' ? ' · Right-to-left presentation' : ''}
            </p>
            {preview.documents.map((doc) => (
              <details key={doc.slug} className="rounded-md border border-neutral-300 p-3">
                <summary className="cursor-pointer font-medium">{doc.title}</summary>
                <div lang={preview.locale} dir={preview.direction} className="mt-3 whitespace-pre-wrap break-words text-sm">{doc.body}</div>
              </details>
            ))}
          </>
        )}
      </section>

      <section aria-labelledby="report-heading" className="space-y-3 rounded-xl border border-neutral-300 p-4">
        <h2 id="report-heading" className="text-lg font-semibold">Report a translation error</h2>
        <TranslationReportForm slugs={slugs} locales={INTENDED_UI_LOCALES.filter((l) => l !== 'en')} defaultLocale={locale === 'en' ? 'fr' : locale} />
        <h3 className="text-base font-semibold">Reports</h3>
        {reports === undefined ? <p role="alert">Reports could not be loaded.</p> : reports.length === 0 ? <p className="text-sm">No reports yet.</p> : (
          <ul className="space-y-3">
            {reports.map((r) => (
              <li key={r.id} className="rounded-md border border-neutral-200 p-3 text-sm">
                <p className="font-medium">{r.slug} · {r.locale}{r.sectionNo ? ` · section ${r.sectionNo}` : ''} · {r.status}</p>
                <p className="mt-1 whitespace-pre-wrap break-words">{r.issue}</p>
                {r.suggestedText ? <p className="mt-1 whitespace-pre-wrap break-words text-neutral-700">Suggested: {r.suggestedText}</p> : null}
                {r.handlerNote ? <p className="mt-1 text-neutral-700">Note: {r.handlerNote}</p> : null}
                <DecideReportForm id={r.id} status={r.status} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="status-heading" className="space-y-3 rounded-xl border border-neutral-300 p-4">
        <h2 id="status-heading" className="text-lg font-semibold">Localization status, versions and publication readiness</h2>
        {overview === undefined ? <p role="alert">Overview could not be loaded.</p> : (
          <div className="overflow-x-auto"><table className="w-full text-start text-sm">
            <thead><tr><th scope="col" className="p-2 text-start">Document</th><th scope="col" className="p-2 text-start">Versions</th><th scope="col" className="p-2 text-start">Open reports</th><th scope="col" className="p-2 text-start">Readiness</th></tr></thead>
            <tbody>
              {overview.documents.map((d) => {
                const published = d.versions.filter((v) => v.status === 'published');
                return (
                  <tr key={d.slug} className="border-t border-neutral-200 align-top">
                    <td className="p-2"><Link className="underline" href={`${LEGAL_ADMIN_PATH}/${d.slug}`}>{d.slug}</Link></td>
                    <td className="p-2">{d.versions.length === 0 ? 'none' : d.versions.map((v) => `${v.locale}/${v.jurisdiction} v${v.versionNo} ${v.status}`).join('; ')}</td>
                    <td className="p-2">{d.openTranslationReports}</td>
                    <td className="p-2">{published.length > 0 ? 'Published (restricted)' : 'Not ready: no published version. Statutory verification and Owner approval are outstanding.'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table></div>
        )}
      </section>

      <section aria-labelledby="compare-heading" className="space-y-3 rounded-xl border border-neutral-300 p-4">
        <h2 id="compare-heading" className="text-lg font-semibold">Compare two versions</h2>
        {overview === undefined ? <p role="alert">Versions could not be loaded.</p> : (
          <form method="get" action={`${LEGAL_ADMIN_PATH}/localization/compare`} className="grid gap-3 sm:grid-cols-3" aria-label="Compare versions">
            {(['from', 'to'] as const).map((name) => (
              <label key={name} className="block text-sm font-medium">{name === 'from' ? 'From version' : 'To version'}
                <select name={name} required className="mt-1 w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm">
                  {overview.documents.flatMap((d) => d.versions.map((v) => <option key={v.id} value={v.id}>{d.slug} {v.locale}/{v.jurisdiction} v{v.versionNo} ({v.status})</option>))}
                </select>
              </label>
            ))}
            <button type="submit" className="self-end rounded-md border border-neutral-400 px-3 py-2 text-sm font-medium">Compare</button>
          </form>
        )}
        <p className="text-sm text-neutral-700">Only versions of the same document and language can be compared.</p>
      </section>

      <section aria-labelledby="accept-heading" className="space-y-3 rounded-xl border border-neutral-300 p-4">
        <h2 id="accept-heading" className="text-lg font-semibold">Acceptance monitoring</h2>
        <p className="text-sm text-neutral-700">Counts only. No customer or owner identity is shown.</p>
        {overview === undefined ? <p role="alert">Acceptance data could not be loaded.</p> : (
          <>
            <p className="text-sm">Current Community terms publication: {overview.acceptance.currentCommunityTerms ? overview.acceptance.currentCommunityTerms.version : 'none published'}</p>
            <p className="text-sm">Community consent grants by version and status: {overview.acceptance.communityMembership.length === 0 ? 'none' : overview.acceptance.communityMembership.map((r) => `${r.consentVersion} ${r.status}: ${r.n}`).join('; ')}</p>
            <p className="text-sm">Business agreement acceptances by version and language: {overview.acceptance.businessAgreement.length === 0 ? 'none' : overview.acceptance.businessAgreement.map((r) => `v${r.versionNo} ${r.locale}: ${r.n}`).join('; ')}</p>
          </>
        )}
      </section>

      <section aria-labelledby="audit-heading" className="space-y-3 rounded-xl border border-neutral-300 p-4">
        <h2 id="audit-heading" className="text-lg font-semibold">Administrative audit history</h2>
        {audit === undefined ? <p role="alert">Audit history is available to approvers only.</p> : audit.length === 0 ? <p className="text-sm">No legal audit events yet.</p> : (
          <ul className="space-y-1 text-sm">{audit.map((a) => <li key={a.id}>{a.createdAt} · {a.action} · {a.entityType}</li>)}</ul>
        )}
      </section>
    </div>
  );
}
