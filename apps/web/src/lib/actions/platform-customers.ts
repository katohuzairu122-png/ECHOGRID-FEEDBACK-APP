'use server';

import { revalidatePath } from 'next/cache';
import type { PlatformCustomerDetailDto } from '@echo-grid-feedback/shared-types';
import { apiFetch, ApiError } from '@/lib/api-client';

export interface CustomerSanctionState {
  error?: string;
  success?: boolean;
}

const MAX_DAYS = 365;

/**
 * Warn, limit or suspend (for a number of days), ban or lift. The server enforces the
 * real rules (admin only, a warning before a suspension or ban, the maximum
 * period); this only builds the request.
 */
export async function applyCustomerSanctionAction(
  customerId: string,
  _prev: CustomerSanctionState,
  formData: FormData,
): Promise<CustomerSanctionState> {
  const action = String(formData.get('action') ?? '');
  const reason = String(formData.get('reason') ?? '').trim();
  const days = Number(formData.get('days') ?? 0);
  const skipWarning = formData.get('skipWarning') === 'on';

  const body: Record<string, unknown> = { action, reason };
  if (action === 'suspend' || action === 'limit') {
    if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) {
      return { error: `Enter a whole number of days between 1 and ${MAX_DAYS}.` };
    }
    body.suspendedUntil = new Date(Date.now() + days * 86_400_000).toISOString();
  }
  if (skipWarning && (action === 'limit' || action === 'suspend' || action === 'ban')) body.skipWarning = true;

  try {
    await apiFetch<PlatformCustomerDetailDto>(`/platform/customers/${customerId}/sanctions`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  } catch (err) {
    if (err instanceof ApiError) return { error: err.message };
    return { error: 'Something went wrong. Please try again.' };
  }

  revalidatePath(`/platform/customers/${customerId}`);
  return { success: true };
}

export interface AccountReportReviewState {
  error?: string;
  success?: boolean;
}

/** Records a review outcome only. The API (admin only, never the reporter, never a member of the reporting business) enforces the rules; a review changes no membership, balance, consent or customer. */
export async function reviewAccountReportAction(
  reportId: string,
  _prev: AccountReportReviewState,
  formData: FormData,
): Promise<AccountReportReviewState> {
  const outcome = String(formData.get('outcome') ?? '');
  const reason = String(formData.get('reason') ?? '').trim();
  if (outcome !== 'dismissed' && outcome !== 'reviewed') return { error: 'Choose an outcome.' };
  if (reason.length < 1 || reason.length > 300) return { error: 'Enter a reason of up to 300 characters.' };
  try {
    await apiFetch(`/platform/customers/reports/${reportId}/review`, { method: 'POST', body: JSON.stringify({ outcome, reason }) });
  } catch (err) {
    if (err instanceof ApiError) return { error: err.message };
    return { error: 'Something went wrong. Please try again.' };
  }
  revalidatePath(`/platform/customers/reports/${reportId}`);
  revalidatePath('/platform/customers/reports');
  return { success: true };
}

export interface AppealDecisionState { error?: string; success?: boolean }

/** The API enforces: administrators only, never the administrator who imposed the sanction, one decision per appeal. An overturn lifts a restriction in force through the audited history. */
export async function decideSanctionAppealAction(appealId: string, _prev: AppealDecisionState, formData: FormData): Promise<AppealDecisionState> {
  const outcome = String(formData.get('outcome') ?? '');
  const reason = String(formData.get('reason') ?? '').trim();
  if (outcome !== 'upheld' && outcome !== 'overturned') return { error: 'Choose an outcome.' };
  if (reason.length < 1 || reason.length > 500) return { error: 'Enter a reason of up to 500 characters.' };
  try {
    await apiFetch(`/platform/customers/appeals/${appealId}/decision`, { method: 'POST', body: JSON.stringify({ outcome, reason }) });
  } catch (err) {
    if (err instanceof ApiError) return { error: err.message };
    return { error: 'Something went wrong. Please try again.' };
  }
  revalidatePath(`/platform/customers/appeals/${appealId}`);
  revalidatePath('/platform/customers/appeals');
  return { success: true };
}

export interface LanguageCorrectionState { error?: string; success?: boolean }

/** An audited administrative correction. The customer remains free to change their own language. */
export async function correctCustomerLanguageAction(customerId: string, _prev: LanguageCorrectionState, formData: FormData): Promise<LanguageCorrectionState> {
  const locale = String(formData.get('locale') ?? '');
  const reason = String(formData.get('reason') ?? '').trim();
  if (!locale) return { error: 'Choose a language.' };
  if (reason.length < 5 || reason.length > 300) return { error: 'Enter a reason of 5 to 300 characters.' };
  try {
    await apiFetch(`/platform/customers/${customerId}/language`, { method: 'PUT', body: JSON.stringify({ locale, reason }) });
  } catch (err) {
    if (err instanceof ApiError) return { error: err.message };
    return { error: 'Something went wrong. Please try again.' };
  }
  revalidatePath(`/platform/customers/${customerId}`);
  return { success: true };
}

export interface AppealReplyState { error?: string; success?: boolean }

/** MASTER-03E: an administrator's reply on an appeal thread. The API enforces administrators only and audits it. */
export async function replyToAppealAction(appealId: string, _prev: AppealReplyState, formData: FormData): Promise<AppealReplyState> {
  const body = String(formData.get('body') ?? '').trim();
  if (body.length < 1 || body.length > 1000) return { error: 'Enter a reply of up to 1000 characters.' };
  try {
    await apiFetch(`/platform/customers/appeals/${appealId}/messages`, { method: 'POST', body: JSON.stringify({ body }) });
  } catch (err) {
    if (err instanceof ApiError) return { error: err.message };
    return { error: 'Something went wrong. Please try again.' };
  }
  revalidatePath(`/platform/customers/appeals/${appealId}`);
  return { success: true };
}
