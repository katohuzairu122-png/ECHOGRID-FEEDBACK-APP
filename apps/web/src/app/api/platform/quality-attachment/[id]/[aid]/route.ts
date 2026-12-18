import { API_BASE_URL } from '@/lib/api-client';
import { getAccessToken } from '@/lib/session';
import { isQualityAttachmentsWebEnabled } from '@/lib/quality-workspace';

export const dynamic = 'force-dynamic';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const noStore = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };

/**
 * MASTER-05 same-origin download for a reviewed screenshot: the browser cannot send the staff token, so this route attaches the session and streams the API's
 * bytes. The API decides everything (platform role, scan status CLEAN, checksum, audit); anything but a PNG/JPEG answer is a plain 404, never cached or rendered inline.
 */
export async function GET(_request: Request, context: { params: Promise<{ id: string; aid: string }> }): Promise<Response> {
  const { id, aid } = await context.params;
  const token = await getAccessToken();
  if (!isQualityAttachmentsWebEnabled() || !UUID.test(id) || !UUID.test(aid) || !token) return new Response('Not found', { status: 404, headers: noStore });
  const upstream = await fetch(`${API_BASE_URL}/api/v1/platform/quality-reports/${id}/attachments/${aid}`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' }).catch(() => null);
  const type = upstream?.headers.get('content-type') ?? '';
  if (!upstream || !upstream.ok || !/^image\/(png|jpeg)$/.test(type)) return new Response('Not found', { status: 404, headers: noStore });
  return new Response(upstream.body, { status: 200, headers: { ...noStore, 'Content-Type': type, 'Content-Disposition': 'attachment; filename="screenshot"', 'Content-Security-Policy': "default-src 'none'; sandbox" } });
}
