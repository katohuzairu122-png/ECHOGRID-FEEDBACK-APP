'use server';

import { revalidatePath } from 'next/cache';
import type { FeedbackFormDraftInput, QrCodeDto } from '@echo-grid-feedback/shared-types';
import { apiFetch, ApiError } from '@/lib/api-client';
import { getActiveBusiness } from '@/lib/business';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';

/** HFR-12B: a failed publish is a RESULT, never a thrown error, so the editor keeps the owner's unsaved draft instead of the page error boundary replacing it. */
export type SaveFeedbackFormResult = { ok: true } | { ok: false; reason: 'invalid' | 'forbidden' | 'failed' };

async function saveFeedbackForm(path: string, payload: { name: string; questions: unknown[] }): Promise<SaveFeedbackFormResult> {
  const business = await getActiveBusiness();
  if (!business) return { ok: false, reason: 'forbidden' };
  try {
    await apiFetch(path, { method: 'POST', businessId: business.id, body: JSON.stringify(payload) });
  } catch (error) {
    rethrowControlFlow(error);
    if (error instanceof ApiError && (error.status === 400 || error.status === 422)) return { ok: false, reason: 'invalid' };
    if (error instanceof ApiError && (error.status === 401 || error.status === 403)) return { ok: false, reason: 'forbidden' };
    return { ok: false, reason: 'failed' };
  }
  revalidatePath('/dashboard/feedback/forms');
  return { ok: true };
}

export async function createFeedbackFormAction(payload: { name: string; questions: unknown[] }): Promise<SaveFeedbackFormResult> {
  return saveFeedbackForm('/feedback-forms', payload);
}

export async function createFeedbackFormVersionAction(formId: string, payload: { name: string; questions: unknown[] }): Promise<SaveFeedbackFormResult> {
  return saveFeedbackForm(`/feedback-forms/${encodeURIComponent(formId)}/versions`, payload);
}

export interface AssignFeedbackFormState {
  error?: 'noBusiness' | 'forbidden' | 'failed';
  success?: true;
}

export async function assignFeedbackFormAction(
  branchId: string,
  versionId: string,
  _state: AssignFeedbackFormState,
): Promise<AssignFeedbackFormState> {
  const business = await getActiveBusiness();
  if (!business) return { error: 'noBusiness' };

  try {
    const qr = await apiFetch<QrCodeDto>(`/branches/${branchId}/qr-code`, { businessId: business.id });
    await apiFetch('/feedback-forms/assign', {
      method: 'POST', businessId: business.id,
      body: JSON.stringify({ qrCodeId: qr.id, versionId }),
    });
    revalidatePath('/dashboard/feedback/forms');
    return { success: true };
  } catch (error) {
    return {
      error: error instanceof ApiError && (error.status === 401 || error.status === 403) ? 'forbidden' : 'failed',
    };
  }
}


/** GUIDED-UX-01E: save, discard and read the caller's own server draft of a new form. A failure is a result, never a throw, so the editor keeps what was typed. */
export type FeedbackFormDraftResult = { ok: true } | { ok: false };

export async function saveFeedbackFormDraftAction(draft: FeedbackFormDraftInput): Promise<FeedbackFormDraftResult> {
  const business = await getActiveBusiness();
  if (!business) return { ok: false };
  try {
    await apiFetch('/feedback-forms/draft', { method: 'PUT', businessId: business.id, body: JSON.stringify(draft) });
    return { ok: true };
  } catch (error) {
    rethrowControlFlow(error);
    return { ok: false };
  }
}

export async function discardFeedbackFormDraftAction(): Promise<FeedbackFormDraftResult> {
  const business = await getActiveBusiness();
  if (!business) return { ok: false };
  try {
    await apiFetch('/feedback-forms/draft', { method: 'DELETE', businessId: business.id });
    return { ok: true };
  } catch (error) {
    rethrowControlFlow(error);
    return { ok: false };
  }
}
