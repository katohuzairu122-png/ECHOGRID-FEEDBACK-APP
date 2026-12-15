'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { ApiError, apiFetch } from '@/lib/api-client';

/**
 * B2B-ACTIVATION-01 (01I): Platform Control Console actions over the existing B2B terms lifecycle and enrollment APIs.
 * Every rule (independent review, digest confirmation, fresh acceptance, verification) is enforced by the API; these
 * actions only pass the operator's input and report the API's stable error code back to the page.
 */
const TERMS_PATH = '/platform/business-network/terms';
const ENROLL_PATH = '/platform/business-network/enrollments';

function codeOf(error: unknown): string {
  return error instanceof ApiError && typeof error.code === 'string' && /^[A-Z0-9_]{3,80}$/.test(error.code)
    ? error.code
    : 'REQUEST_FAILED';
}

async function send(path: string, body: unknown, back: string): Promise<void> {
  try {
    await apiFetch(path, { method: 'POST', body: JSON.stringify(body) });
  } catch (error) {
    redirect(`${back}?error=${codeOf(error)}`);
  }
  revalidatePath(back);
  redirect(`${back}?updated=1`);
}

export async function createB2bTermsDraftAction(formData: FormData): Promise<void> {
  const version = String(formData.get('version') ?? '').trim();
  const termsText = String(formData.get('termsText') ?? '');
  if (!version || version.length > 64 || !termsText.trim() || termsText.length > 100_000) {
    redirect(`${TERMS_PATH}?error=INVALID_DRAFT`);
  }
  await send('/platform/b2b/terms/drafts', { version, termsText }, TERMS_PATH);
}

export async function submitB2bTermsAction(version: string): Promise<void> {
  await send(`/platform/b2b/terms/${encodeURIComponent(version)}/submit`, {}, TERMS_PATH);
}

export async function reviewB2bTermsAction(version: string, decision: 'approved' | 'rejected', formData: FormData): Promise<void> {
  const reason = String(formData.get('reason') ?? '').trim();
  if (!reason) redirect(`${TERMS_PATH}?error=REASON_REQUIRED`);
  await send(`/platform/b2b/terms/${encodeURIComponent(version)}/review`, { decision, reason }, TERMS_PATH);
}

export async function activateB2bTermsAction(
  version: string,
  digest: string,
  supersedesVersion: string | null,
  formData: FormData,
): Promise<void> {
  const reason = String(formData.get('reason') ?? '').trim();
  // The confirmation box carries the digest of the text shown on the page; the API refuses any other digest.
  if (formData.get('confirmDigest') !== digest) redirect(`${TERMS_PATH}?error=CONFIRMATION_REQUIRED`);
  if (!reason) redirect(`${TERMS_PATH}?error=REASON_REQUIRED`);
  await send(
    `/platform/b2b/terms/${encodeURIComponent(version)}/activate`,
    { confirmDigest: digest, supersedesVersion, reason },
    TERMS_PATH,
  );
}

export async function enrollB2bBusinessAction(
  businessId: string,
  termsVersion: string,
  acceptanceRef: string,
  consentingUserId: string,
): Promise<void> {
  await send(
    `/platform/b2b/participations/${encodeURIComponent(businessId)}/enroll`,
    { termsVersion, acceptanceRef, consentingUserId },
    ENROLL_PATH,
  );
}
