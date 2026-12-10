import { loadLegalVersion } from '@/lib/legal/legal-center-api';
import { buildDownloadText, downloadFilename, findLegalDocument, LEGAL_VERSION_ID_PATTERN } from '@/lib/legal/legal-center';

export const dynamic = 'force-dynamic';

/** Downloads exactly the selected published or superseded version; never a newer text, never a draft. */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  if (!findLegalDocument(slug) || !LEGAL_VERSION_ID_PATTERN.test(id)) return new Response('Not found.', { status: 404 });
  const loaded = await loadLegalVersion(slug, id);
  if (loaded.state === 'error') return new Response('Temporarily unavailable.', { status: 503 });
  if (!loaded.value) return new Response('Not found.', { status: 404 });
  return new Response(buildDownloadText(loaded.value), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Content-Disposition': `attachment; filename="${downloadFilename(loaded.value)}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=300',
    },
  });
}
