'use server';

import { revalidatePath } from 'next/cache';
import { qualityTransitionInputSchema, qualityReopenInputSchema } from '@echo-grid-feedback/shared-types';
import { apiFetch, ApiError } from '@/lib/api-client';
import { customerApiFetch } from '@/lib/customer-api-client';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { isQualityReportsWebEnabled } from '@/lib/quality-workspace';

export type QualityActionState = { ok?: 'saved' | 'reopened'; error?: 'invalid' | 'illegal' | 'verifier' | 'conflict' | 'unavailable' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function mapError(error: unknown): QualityActionState {
  if (error instanceof ApiError) {
    if (error.code === 'VERIFIER_MUST_DIFFER') return { error: 'verifier' };
    if (error.code === 'ILLEGAL_TRANSITION' || error.code === 'REOPEN_WINDOW_ENDED' || error.code === 'DUPLICATE_CHAIN') return { error: 'illegal' };
    if (error.code === 'REOPEN_CONFLICT') return { error: 'conflict' };
    if (error.status === 400 || error.status === 404) return { error: 'invalid' };
  }
  return { error: 'unavailable' };
}

/** Staff status change. The role, the legality and the verifier rule are all enforced by the API; this only shapes the request from the listed fields. */
export async function transitionQualityReportAction(_previous: QualityActionState, form: FormData): Promise<QualityActionState> {
  if (!isQualityReportsWebEnabled()) return { error: 'unavailable' };
  const id = String(form.get('id') ?? '');
  const note = String(form.get('note') ?? '').trim();
  const publicMessage = String(form.get('publicMessage') ?? '').trim();
  const duplicateOfId = String(form.get('duplicateOfId') ?? '').trim();
  if (!UUID.test(id)) return { error: 'invalid' };
  const parsed = qualityTransitionInputSchema.safeParse({
    to: String(form.get('to') ?? ''), ...(note ? { note } : {}), ...(publicMessage ? { publicMessage } : {}), ...(duplicateOfId ? { duplicateOfId } : {}),
  });
  if (!parsed.success) return { error: 'invalid' };
  try {
    await apiFetch(`/platform/quality-reports/${id}/transition`, { method: 'POST', body: JSON.stringify(parsed.data) });
    revalidatePath(`/platform/quality/${id}`); revalidatePath('/platform/quality');
    return { ok: 'saved' };
  } catch (error) { rethrowControlFlow(error); return mapError(error); }
}

/** The reporter reopens their own report. `plane` says which session to use; the API checks ownership. */
export async function reopenOwnQualityReportAction(plane: 'customer' | 'staff', _previous: QualityActionState, form: FormData): Promise<QualityActionState> {
  if (!isQualityReportsWebEnabled()) return { error: 'unavailable' };
  const id = String(form.get('id') ?? '');
  const parsed = qualityReopenInputSchema.safeParse({ note: String(form.get('note') ?? '') });
  if (!UUID.test(id) || !parsed.success) return { error: 'invalid' };
  const page = plane === 'customer' ? '/loyalty/dashboard/reports' : '/dashboard/reports';
  try {
    if (plane === 'customer') await customerApiFetch(`/customer-quality-reports/${id}/reopen`, { method: 'POST', body: JSON.stringify(parsed.data) }, page);
    else await apiFetch(`/staff-quality-reports/${id}/reopen`, { method: 'POST', body: JSON.stringify(parsed.data) });
    revalidatePath(page);
    return { ok: 'reopened' };
  } catch (error) { rethrowControlFlow(error); return mapError(error); }
}
