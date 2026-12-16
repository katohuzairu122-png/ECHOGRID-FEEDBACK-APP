'use server';

import { redirect } from 'next/navigation';
import { getLocale } from 'next-intl/server';
import { qualityReportInputSchema, QUALITY_CONFIDENTIAL_CATEGORY } from '@echo-grid-feedback/shared-types';
import { ApiError } from '../api-error';
import { apiFetch } from '../api-client';
import { rethrowControlFlow } from '../rethrow-control-flow';
import { isQualityReportsPanelEnabled } from '../quality-report';
import { qualityContextExtras } from '../quality-report-context';
import type { QualityReportState } from '../actions/quality-report';
import { requireCashierOrigin } from './host-guard';
import { ensureCashierAccess } from './auth-api';
import { runInCashierSurface } from './surface';

/** The one place a cashier report is raised from (the Account screen); the route is fixed here and never read from the form. */
const CASHIER_REPORT_ROUTE = '/cashier/account';

/**
 * QUALITY-01 batch 5: a cashier submits a product-problem report under the cashier credential. It calls ONLY `POST /staff-quality-reports`, the single
 * allow-list addition the Owner approved; the reporter role ('cashier') and identity come from the verified token on the API, never from the form.
 * Confidential matters are refused here and never sent, exactly as for every other surface.
 */
export async function cashierSubmitQualityReportAction(_previous: QualityReportState, form: FormData): Promise<QualityReportState> {
  await requireCashierOrigin();
  if (!isQualityReportsPanelEnabled()) return { error: 'unavailable' };
  const category = String(form.get('category') ?? '');
  if (category === QUALITY_CONFIDENTIAL_CATEGORY) return { error: 'confidential' };
  const locale = await getLocale();
  const parsed = qualityReportInputSchema.safeParse({
    category,
    description: String(form.get('description') ?? ''),
    context: { route: CASHIER_REPORT_ROUTE, locale, deviceCategory: String(form.get('deviceCategory') ?? 'unknown'), ...qualityContextExtras({ category, locale, translationKey: '', appVersion: process.env.APP_VERSION }) },
  });
  if (!parsed.success) return { error: 'invalid' };
  if (!(await ensureCashierAccess())) redirect('/cashier/login');
  try {
    const sent = await runInCashierSurface(() => apiFetch<{ id: string; duplicate: boolean }>('/staff-quality-reports', { method: 'POST', body: JSON.stringify(parsed.data) }));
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
