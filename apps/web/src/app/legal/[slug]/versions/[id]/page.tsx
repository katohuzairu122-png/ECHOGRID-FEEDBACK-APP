import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { LegalShell } from '@/components/legal-center/legal-shell';
import { LegalDocumentView } from '@/components/legal-center/legal-document-view';
import { loadLegalVersion } from '@/lib/legal/legal-center-api';
import { findLegalDocument, LEGAL_VERSION_ID_PATTERN } from '@/lib/legal/legal-center';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Legal Center - document version' };

/**
 * One exact published or superseded version, read by id from the public API. A draft, an approved-but-unpublished
 * version or an unknown id is indistinguishable from "not found": the API never returns it.
 */
export default async function LegalVersionPage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  if (!findLegalDocument(slug) || !LEGAL_VERSION_ID_PATTERN.test(id)) notFound();
  const loaded = await loadLegalVersion(slug, id);
  if (loaded.state === 'error' || !loaded.value) notFound();
  return (
    <LegalShell activeSlug={slug}>
      <LegalDocumentView
        version={loaded.value}
        contactEmail={process.env.LEGAL_CONTACT_EMAIL ?? null}
        historyHref={`/legal/${slug}/history`}
        downloadHref={`/legal/${slug}/versions/${id}/download`}
        currentHref={`/legal/${slug}${loaded.value.jurisdiction === 'GLOBAL' ? '' : `?jurisdiction=${loaded.value.jurisdiction}`}`}
      />
    </LegalShell>
  );
}
