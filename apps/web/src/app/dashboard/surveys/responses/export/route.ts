import { redirect } from 'next/navigation';
import { getActiveBusiness } from '@/lib/business';
import { apiFetch } from '@/lib/api-client';
import { classifyReadFailure } from '@/lib/read-failure';
import { safeUuid } from '@/lib/business-surveys-data';
import type { SurveyResponseExportDto } from '@/lib/business-surveys-types';

/**
 * SURVEYS-EXPORT-01: CSV download of one campaign's completed responses. A same-origin form POST (the API route is a POST so the export
 * is audited). The API enforces the survey:responses:view permission and the business scope; this handler only checks that the request
 * came from this site, turns the API's CSV text into a file, and sends the person back with a status when it could not be produced.
 * The file carries no customer identity: the same anonymous reference, time, source and answers the Responses list shows.
 */
const noStore = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
const BACK = '/dashboard/surveys/responses';

function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch {
    return false;
  }
}

function back(request: Request, campaign: string | null, status: 'failed' | 'forbidden'): Response {
  const target = new URL(BACK, request.url);
  if (campaign) target.searchParams.set('campaign', campaign);
  target.searchParams.set('export', status);
  return Response.redirect(target, 303);
}

export async function POST(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return new Response('Forbidden', { status: 403, headers: noStore });
  const form = await request.formData().catch(() => null);
  const field = form?.get('campaign');
  const campaign = safeUuid(typeof field === 'string' ? field : undefined);
  if (!campaign) return back(request, null, 'failed');
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  let data: SurveyResponseExportDto;
  try {
    data = await apiFetch<SurveyResponseExportDto>(`/surveys/campaigns/${campaign}/responses/export`, { method: 'POST', businessId: business.id, cache: 'no-store' });
  } catch (error) {
    const failure = classifyReadFailure(error);
    if (failure === 'login') redirect('/login');
    return back(request, campaign, failure === 'forbidden' ? 'forbidden' : 'failed');
  }
  const day = new Date().toISOString().slice(0, 10);
  const filename = `survey-responses-${campaign.slice(0, 8)}-${day}${data.truncated ? `-newest-${data.maxRows}` : ''}.csv`;
  // The byte order mark lets Excel read Arabic, Urdu, Hindi and other non-Latin answers as UTF-8.
  return new Response(`\uFEFF${data.csv}`, {
    status: 200,
    headers: { ...noStore, 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${filename}"`, 'X-Export-Truncated': String(data.truncated) },
  });
}
