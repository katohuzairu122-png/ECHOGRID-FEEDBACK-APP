'use server';

import { getLocale } from 'next-intl/server';
import { qualityAnonymousReportInputSchema, qualityReportInputSchema, QUALITY_CONFIDENTIAL_CATEGORY } from '@echo-grid-feedback/shared-types';
import { qualityContextExtras } from '@/lib/quality-report-context';
import { ApiError, apiFetch } from '@/lib/api-client';
import { publicApiFetch } from '@/lib/public-api-client';
import { isAnonymousReportRoute } from '@/lib/quality-report-routes';
import { customerApiFetch } from '@/lib/customer-api-client';
import { hasCustomerSession } from '@/lib/customer-session';
import { hasSession } from '@/lib/session';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { isQualityReportsPanelEnabled } from '@/lib/quality-report';

export type QualityReportState = { ok?: 'sent' | 'duplicate'; error?: 'invalid' | 'unavailable' | 'limit' | 'confidential' };
type Sent = { id: string; duplicate: boolean };

/**
 * Sends a report. Only the listed fields are read from the form; the locale comes from the request, the role and the reporter from the verified session
 * on the API (never from the form). Nothing is sent that the shared contract does not allow, and no cookie, token or storage value is ever read into it.
 */
export async function submitQualityReportAction(_previous: QualityReportState, form: FormData): Promise<QualityReportState> {
  if (!isQualityReportsPanelEnabled()) return { error: 'unavailable' };
  const category = String(form.get('category') ?? '');
  if (category === QUALITY_CONFIDENTIAL_CATEGORY) return { error: 'confidential' };
  const route = String(form.get('route') ?? '');
  const locale = await getLocale();
  const parsed = qualityReportInputSchema.safeParse({
    category,
    description: String(form.get('description') ?? ''),
    context: { route, locale, deviceCategory: String(form.get('deviceCategory') ?? 'unknown'), ...qualityContextExtras({ category, locale, translationKey: String(form.get('translationKey') ?? ''), appVersion: process.env.APP_VERSION }) },
  });
  if (!parsed.success) return { error: 'invalid' };

  try {
    // Signed out: an anonymous report. Decided ONLY by the absence of both sessions on the server (never by a form field), only from the public-page allow-list,
    // with the shorter anonymous contract. A filled honeypot is answered with a quiet success and nothing is stored or sent.
    if (!(await hasCustomerSession()) && !(await hasSession())) {
      if (!isAnonymousReportRoute(route)) return { error: 'unavailable' };
      if (String(form.get('website') ?? '').trim() !== '') return { ok: 'sent' };
      const anon = qualityAnonymousReportInputSchema.safeParse(parsed.data);
      if (!anon.success) return { error: 'invalid' };
      const result = await publicApiFetch<{ duplicate: boolean }>('/public-quality-reports', { method: 'POST', body: JSON.stringify(anon.data) });
      return { ok: result.duplicate ? 'duplicate' : 'sent' };
    }
    // A customer area is reported as the customer; everywhere else as the signed-in staff user (a browser can hold both).
    const customerArea = route.startsWith('/loyalty') || route.startsWith('/account');
    const asCustomer = (await hasCustomerSession()) && (customerArea || !(await hasSession()));
    const init = { method: 'POST', body: JSON.stringify(parsed.data) } satisfies RequestInit;
    const sent = asCustomer
      ? await customerApiFetch<Sent>('/customer-quality-reports', init, route || undefined)
      : (await hasSession()) ? await apiFetch<Sent>('/staff-quality-reports', init) : null;
    if (!sent) return { error: 'unavailable' };
    return { ok: sent.duplicate ? 'duplicate' : 'sent' };
  } catch (error) {
    rethrowControlFlow(error);
    if (error instanceof ApiError) {
      if (error.status === 429) return { error: 'limit' };
      if (error.status === 400) return { error: 'invalid' };
      if (error.status === 422) return { error: 'confidential' };
    }
    return { error: 'unavailable' };
  }
}
