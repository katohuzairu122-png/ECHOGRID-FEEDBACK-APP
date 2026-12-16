'use server';

import { revalidatePath } from 'next/cache';
import { getLocale } from 'next-intl/server';
import { translationCorrectionCreateSchema, translationCorrectionTransitionSchema, translationNoticeAckSchema, TRANSLATION_NOTICE_VERSION } from '@echo-grid-feedback/shared-types';
import { apiFetch, ApiError } from '@/lib/api-client';
import { customerApiFetch } from '@/lib/customer-api-client';
import { hasCustomerSession } from '@/lib/customer-session';
import { hasSession } from '@/lib/session';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { isTranslationGovernanceWebEnabled, isTranslationNoticeWebEnabled } from '@/lib/translation-governance';

export type TranslationActionState = { ok?: 'saved' | 'created'; error?: 'invalid' | 'illegal' | 'admin' | 'approver' | 'revision' | 'unavailable' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 02C. Records that the signed-in person saw the notice. Best effort and silent: the notice is never blocked by this call, an anonymous visitor records nothing,
 * and the language is the request's own (never taken from the caller). Which session to use follows the same rule as the report panel.
 */
export async function acknowledgeTranslationNoticeAction(route: string): Promise<void> {
  if (!isTranslationNoticeWebEnabled()) return;
  const parsed = translationNoticeAckSchema.safeParse({ locale: await getLocale(), noticeVersion: TRANSLATION_NOTICE_VERSION });
  if (!parsed.success) return;
  try {
    const customerArea = route.startsWith('/loyalty') || route.startsWith('/account');
    const asCustomer = (await hasCustomerSession()) && (customerArea || !(await hasSession()));
    const init = { method: 'POST', body: JSON.stringify(parsed.data) } satisfies RequestInit;
    if (asCustomer) await customerApiFetch('/customer-translation-notice', init, route || undefined);
    else if (await hasSession()) await apiFetch('/staff-translation-notice', init);
  } catch (error) { rethrowControlFlow(error); }
}

function mapError(error: unknown): TranslationActionState {
  if (error instanceof ApiError) {
    if (error.code === 'ADMIN_ONLY') return { error: 'admin' };
    if (error.code === 'APPROVER_MUST_DIFFER') return { error: 'approver' };
    if (error.code === 'REVISION_NOT_REGENERATED') return { error: 'revision' };
    if (error.code === 'ILLEGAL_TRANSITION') return { error: 'illegal' };
    if (error.status === 400 || error.status === 404 || error.status === 422) return { error: 'invalid' };
  }
  return { error: 'unavailable' };
}

/** 02E. A staff member proposes a correction. Only the listed fields are read; the revision it is proposed against comes from the API. */
export async function createTranslationCorrectionAction(_previous: TranslationActionState, form: FormData): Promise<TranslationActionState> {
  if (!isTranslationGovernanceWebEnabled()) return { error: 'unavailable' };
  const parsed = translationCorrectionCreateSchema.safeParse({
    locale: String(form.get('locale') ?? ''), translationKey: String(form.get('translationKey') ?? '').trim(), proposedText: String(form.get('proposedText') ?? ''),
  });
  if (!parsed.success) return { error: 'invalid' };
  try {
    await apiFetch('/platform/translation-governance/corrections', { method: 'POST', body: JSON.stringify(parsed.data) });
    revalidatePath('/platform/translation');
    return { ok: 'created' };
  } catch (error) { rethrowControlFlow(error); return mapError(error); }
}

/** 02E. A status change. The role, the order, the approver rule and the release rule are all enforced by the API. */
export async function transitionTranslationCorrectionAction(_previous: TranslationActionState, form: FormData): Promise<TranslationActionState> {
  if (!isTranslationGovernanceWebEnabled()) return { error: 'unavailable' };
  const id = String(form.get('id') ?? '');
  const note = String(form.get('note') ?? '').trim();
  const releaseReference = String(form.get('releaseReference') ?? '').trim();
  if (!UUID.test(id)) return { error: 'invalid' };
  const parsed = translationCorrectionTransitionSchema.safeParse({ to: String(form.get('to') ?? ''), ...(note ? { note } : {}), ...(releaseReference ? { releaseReference } : {}) });
  if (!parsed.success) return { error: 'invalid' };
  try {
    await apiFetch(`/platform/translation-governance/corrections/${id}/transition`, { method: 'POST', body: JSON.stringify(parsed.data) });
    revalidatePath(`/platform/translation/${id}`); revalidatePath('/platform/translation');
    return { ok: 'saved' };
  } catch (error) { rethrowControlFlow(error); return mapError(error); }
}
