import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { LegalShell } from '@/components/legal-center/legal-shell';
import { LegalDocumentView } from '@/components/legal-center/legal-document-view';
import { loadLegalIndex, loadPublishedSelection } from '@/lib/legal/legal-center-api';
import { findLegalDocument, languageStates, parseJurisdiction } from '@/lib/legal/legal-center';
import { TranslationStatusPanel } from '@/components/legal-center/translation-status-panel';
import { COMMUNITY_TERMS_SLUG } from '@/lib/legal/community-terms-bridge';
import { loadCommunityTermsBridge } from '@/lib/legal/community-terms-bridge-api';
import { B2B_TERMS_SLUG } from '@/lib/legal/business-agreement';
import { loadB2bTermsBridge } from '@/lib/legal/business-agreement-api';
import { B2bTermsBridgeNote } from '@/components/legal-center/b2b-terms-bridge-note';
import { CommunityTermsBridgeNote } from '@/components/legal-center/community-terms-bridge-note';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

/** Legacy pages that already exist and stay available as the current fallback until a replacement is published. */
const LEGACY_FALLBACK: Record<string, string> = { 'terms-of-service': '/terms', 'privacy-policy': '/privacy', 'cookie-notice': '/cookies' };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const doc = findLegalDocument(slug);
  return doc ? { title: 'Legal Center' } : { title: 'Legal Center', robots: { index: false } };
}

export default async function LegalDocumentPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const doc = findLegalDocument(slug);
  if (!doc) notFound();
  const jurisdiction = parseJurisdiction((await searchParams).jurisdiction);
  const t = await getTranslations('legal');
  const locale = await getLocale();
  const [selection, index] = await Promise.all([loadPublishedSelection(slug, locale, jurisdiction), loadLegalIndex()]);
  // LEGAL-CENTER-01F: publishing this document here does not by itself open Community joining; say so accurately.
  const bridge = slug === COMMUNITY_TERMS_SLUG ? await loadCommunityTermsBridge() : null;
  // LEGAL-CENTER-01G: the same honesty for B2B participation terms, whose acceptance stays with the B2B terms authority.
  const b2bBridge = slug === B2B_TERMS_SLUG ? await loadB2bTermsBridge() : null;
  const bridgeNote = bridge ? <div className="mt-6"><CommunityTermsBridgeNote status={bridge} /></div>
    : b2bBridge ? <div className="mt-6"><B2bTermsBridgeNote status={b2bBridge} /></div> : null;

  if (selection.state === 'error') {
    return <LegalShell activeSlug={slug}><h1 className="text-2xl font-bold text-neutral-950">{t(`docs.${doc.key}`)}</h1><p role="status" className="mt-4 rounded-md bg-white p-4 text-neutral-700">{t('loadError')}</p></LegalShell>;
  }
  if (selection.value.state === 'unavailable') {
    const fallback = LEGACY_FALLBACK[slug];
    return (
      <LegalShell activeSlug={slug}>
        <h1 className="text-2xl font-bold text-neutral-950">{t(`docs.${doc.key}`)}</h1>
        <p role="status" className="mt-4 rounded-xl border border-neutral-200 bg-white p-5 text-neutral-800">{t('unavailable')}</p>
        {bridgeNote}
        {fallback ? <p className="mt-3 text-sm"><Link href={fallback} className="text-brand-700 underline">{t('interimLink')}</Link></p> : null}
        <p className="mt-6 text-sm"><Link href="/legal" className="text-brand-700 underline">{t('backToCenter')}</Link></p>
      </LegalShell>
    );
  }
  const { version, translationUnavailableFor } = selection.value;
  const entry = index.state === 'ok' ? index.value.find((d) => d.slug === slug) : undefined;
  const others = [...new Set((entry?.published ?? []).map((p) => p.jurisdiction))].filter((j) => j !== version.jurisdiction);
  return (
    <LegalShell activeSlug={slug}>
      <LegalDocumentView
        version={version}
        translationUnavailableFor={translationUnavailableFor}
        contactEmail={process.env.LEGAL_CONTACT_EMAIL ?? null}
        historyHref={`/legal/${slug}/history`}
        downloadHref={`/legal/${slug}/versions/${version.versionId}/download`}
      />
      <TranslationStatusPanel languages={languageStates(entry?.published, version.jurisdiction)} />
      {others.length > 0 ? (
        <p className="mt-4 text-sm text-neutral-600">
          {t('otherVariants')}:{' '}
          {others.map((j, i) => (
            <span key={j}>
              {i > 0 ? ', ' : ''}
              <Link href={j === 'GLOBAL' ? `/legal/${slug}` : `/legal/${slug}?jurisdiction=${j}`} className="text-brand-700 underline">{j === 'GLOBAL' ? t('meta.global') : j}</Link>
            </span>
          ))}
        </p>
      ) : null}
      {bridgeNote}
    </LegalShell>
  );
}
