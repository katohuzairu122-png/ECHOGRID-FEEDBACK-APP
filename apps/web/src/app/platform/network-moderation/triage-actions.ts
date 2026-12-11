'use server';

import { revalidatePath } from 'next/cache';
import { apiFetch, ApiError } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { APPEAL_OUTCOMES } from '@echo-grid-feedback/shared-types';
import { canModerate, moderationPath } from './moderation';
import { isHandle, isReasonCode, isUuid, parseRescreen, type RescreenResult } from './triage';

export interface TriageState { notice?: string; error?: string; rescreen?: RescreenResult }

function failure(error: unknown): TriageState {
  rethrowControlFlow(error);
  if (error instanceof ApiError) {
    if (error.status === 401 || error.status === 403) return { error: error.code === 'APPEAL_ADMIN_REQUIRED' ? 'This appeal needs a platform administrator.' : 'This session is not authorized for that action.' };
    if (error.status === 404) return { error: 'The item is unavailable.' };
    if (error.status === 409) return { error: 'The item changed or was already handled. Refresh the queue before retrying.' };
    if (error.status === 422 || error.status === 400) return { error: error.message };
  }
  return { error: 'The action could not be confirmed. Check the queue before retrying.' };
}

/** One report-triage action on one post. The API owns the rules (urgent-only hiding, reviewer separation, no enforcement on a hide); this only forwards. */
export async function triageReportAction(_previous: TriageState, form: FormData): Promise<TriageState> {
  const operation = String(form.get('operation') ?? '');
  const handle = String(form.get('handle') ?? '');
  try {
    if (!canModerate(await getCurrentUser())) return { error: 'Platform administrator access is required.' };
    if (!isHandle(handle)) return { error: 'Invalid post reference.' };
    if (operation === 'rescreen') {
      const result = parseRescreen(await apiFetch<unknown>(`${moderationPath}/reports/${handle}/rescreen`, { cache: 'no-store' }));
      return result ? { rescreen: result } : { error: 'The re-screen answer could not be read.' };
    }
    if (operation === 'hide' || operation === 'dismiss') {
      if (form.get('confirm') !== 'on') return { error: 'Confirm the action for this post.' };
      await apiFetch(`${moderationPath}/reports/${handle}/${operation}`, { method: 'POST' });
      revalidatePath(`${moderationPath}/reports`);
      return { notice: operation === 'hide' ? 'Post hidden pending review. No enforcement was recorded.' : 'Reports dismissed.' };
    }
    if (operation === 'confirm') {
      if (form.get('confirm') !== 'on') return { error: 'Confirm the action for this post.' };
      const reason = String(form.get('reason') ?? '');
      if (reason !== '' && !isReasonCode(reason)) return { error: 'Choose a listed reason.' };
      await apiFetch(`${moderationPath}/reports/${handle}/confirm`, { method: 'POST', body: JSON.stringify(reason ? { reasonCode: reason } : {}) });
      revalidatePath(`${moderationPath}/reports`);
      return { notice: 'Violation confirmed. The post was removed and the business was notified.' };
    }
    return { error: 'Choose a supported action.' };
  } catch (error) {
    return failure(error);
  }
}

export async function decideAppealAction(_previous: TriageState, form: FormData): Promise<TriageState> {
  try {
    if (!canModerate(await getCurrentUser())) return { error: 'Platform administrator access is required.' };
    const id = String(form.get('id') ?? '');
    const outcome = APPEAL_OUTCOMES.find((o) => o === form.get('outcome'));
    const reason = String(form.get('reason') ?? '').trim();
    const replacement = String(form.get('replacement') ?? '');
    if (!isUuid(id) || !outcome) return { error: 'Choose a decision.' };
    if (reason === '' || [...reason].length > 1000) return { error: 'Write the reason for the decision (up to 1,000 characters).' };
    if (outcome === 'modified' && !isReasonCode(replacement)) return { error: 'Choose the replacement reason.' };
    if (form.get('confirm') !== 'on') return { error: 'Confirm the decision.' };
    await apiFetch(`${moderationPath}/appeals/${id}/decide`, {
      method: 'POST', body: JSON.stringify({ outcome, reason, ...(outcome === 'modified' ? { replacementReasonCode: replacement } : {}) }),
    });
    revalidatePath(`${moderationPath}/appeals`);
    return { notice: 'Decision recorded. The business was notified.' };
  } catch (error) {
    return failure(error);
  }
}
