'use server';

import { revalidatePath } from 'next/cache';
import { qualityTransitionInputSchema, qualityReopenInputSchema, qualityHandlingInputSchema } from '@echo-grid-feedback/shared-types';
import { apiFetch, ApiError } from '@/lib/api-client';
import { customerApiFetch } from '@/lib/customer-api-client';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { isQualityAttachmentsWebEnabled, isQualityReportsWebEnabled } from '@/lib/quality-workspace';

export type QualityActionState = { ok?: 'saved' | 'reopened'; error?: 'invalid' | 'illegal' | 'verifier' | 'conflict' | 'assignee' | 'irreversible' | 'unavailable' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function mapError(error: unknown): QualityActionState {
  if (error instanceof ApiError) {
    if (error.code === 'VERIFIER_MUST_DIFFER') return { error: 'verifier' };
    if (error.code === 'ILLEGAL_TRANSITION' || error.code === 'REOPEN_WINDOW_ENDED' || error.code === 'DUPLICATE_CHAIN') return { error: 'illegal' };
    if (error.code === 'REOPEN_CONFLICT') return { error: 'conflict' };
    if (error.code === 'ASSIGNEE_INVALID') return { error: 'assignee' };
    if (error.code === 'ESCALATION_IRREVERSIBLE' || error.code === 'EVIDENCE_IRREVERSIBLE') return { error: 'irreversible' };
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

/** MASTER-05 staff handling. Only fields the person changed are sent; the API enforces the role, the assignee rule and the one-way rules. */
export async function handleQualityReportAction(_previous: QualityActionState, form: FormData): Promise<QualityActionState> {
  if (!isQualityReportsWebEnabled()) return { error: 'unavailable' };
  const id = String(form.get('id') ?? '');
  if (!UUID.test(id)) return { error: 'invalid' };
  const assignee = String(form.get('assigneeUserId') ?? '').trim();
  const reason = String(form.get('reason') ?? '').trim();
  const flag = (name: string, current: string) => (String(form.get(name) ?? '') === 'on') !== (current === 'true');
  const draft: Record<string, unknown> = {};
  if (assignee) draft.assigneeUserId = assignee;
  if (String(form.get('priority') ?? '') !== String(form.get('priorityCurrent') ?? '')) draft.priority = String(form.get('priority') ?? '');
  if (String(form.get('retentionClass') ?? '') !== String(form.get('retentionCurrent') ?? '')) draft.retentionClass = String(form.get('retentionClass') ?? '');
  if (String(form.get('escalated') ?? '') === 'on' && String(form.get('escalatedCurrent') ?? '') !== 'true') draft.escalate = true;
  if (flag('legalHold', String(form.get('legalHoldCurrent') ?? ''))) draft.legalHold = String(form.get('legalHold') ?? '') === 'on';
  if (reason) draft.reason = reason;
  const parsed = qualityHandlingInputSchema.safeParse(draft);
  if (!parsed.success) return { error: 'invalid' };
  try {
    await apiFetch(`/platform/quality-reports/${id}/handling`, { method: 'POST', body: JSON.stringify(parsed.data) });
    revalidatePath(`/platform/quality/${id}`); revalidatePath('/platform/quality');
    return { ok: 'saved' };
  } catch (error) { rethrowControlFlow(error); return mapError(error); }
}

/** MASTER-05: re-runs the malware scan for a screenshot that was pending or unscanned. The API refuses an already-scanned file. */
export async function rescanQualityAttachmentAction(_previous: QualityActionState, form: FormData): Promise<QualityActionState> {
  if (!isQualityAttachmentsWebEnabled()) return { error: 'unavailable' };
  const id = String(form.get('id') ?? ''); const aid = String(form.get('attachmentId') ?? '');
  if (!UUID.test(id) || !UUID.test(aid)) return { error: 'invalid' };
  try {
    await apiFetch(`/platform/quality-reports/${id}/attachments/${aid}/rescan`, { method: 'POST' });
    revalidatePath(`/platform/quality/${id}`);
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
