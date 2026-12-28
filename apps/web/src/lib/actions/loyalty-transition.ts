'use server';

import { revalidatePath } from 'next/cache';
import type { TransitionImpact, TransitionAssessment } from '@echo-grid-feedback/shared-types';
import { ApiError } from '@/lib/api-error';
import { apiFetch } from '@/lib/api-client';
import { getActiveBusiness } from '@/lib/business';

/** D12-TRANSITION-FINAL-R02: server actions for the Owner transition interface. Every decision is the API's; these only forward and translate failures into stable codes. */
export type TransitionErrorCode =
  | 'NO_BUSINESS' | 'INVALID' | 'UNAVAILABLE' | 'OWNER_REQUIRED' | 'NOT_ELIGIBLE' | 'BLOCKED' | 'IMPACT_CHANGED' | 'ACKNOWLEDGEMENT_REQUIRED'
  | 'WRONG_PASSWORD' | 'WRONG_CODE' | 'LOCKED' | 'MFA_UNAVAILABLE' | 'MFA_NOT_ENROLLED' | 'MFA_ALREADY_ENROLLED' | 'PROOF_INVALID' | 'KEY_REUSED' | 'MISMATCH' | 'FAILED';

export interface TransitionPreviewView { impact: TransitionImpact; impactDigest: string; eligibility: string[]; assessment: TransitionAssessment }
export type TransitionResult<T extends object = object> = ({ ok: true } & T) | { ok: false; code: TransitionErrorCode };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DIGEST = /^[a-f0-9]{64}$/;

function translate(error: unknown): TransitionErrorCode {
  if (!(error instanceof ApiError)) return 'FAILED';
  switch (error.code) {
    case 'NOT_FOUND': return 'UNAVAILABLE';
    case 'PROGRAM_OWNER_REQUIRED': return 'OWNER_REQUIRED';
    case 'TRANSITION_NOT_ELIGIBLE': return 'NOT_ELIGIBLE';
    case 'TRANSITION_BLOCKED': return 'BLOCKED';
    case 'TRANSITION_IMPACT_CHANGED': return 'IMPACT_CHANGED';
    case 'OWNER_ACKNOWLEDGEMENT_REQUIRED': return 'ACKNOWLEDGEMENT_REQUIRED';
    case 'INVALID_CREDENTIALS': return 'WRONG_PASSWORD';
    case 'MFA_CODE_INVALID': return 'WRONG_CODE';
    case 'MFA_LOCKED': return 'LOCKED';
    case 'MFA_UNAVAILABLE': return 'MFA_UNAVAILABLE';
    case 'MFA_NOT_ENROLLED': return 'MFA_NOT_ENROLLED';
    case 'MFA_ALREADY_ENROLLED': return 'MFA_ALREADY_ENROLLED';
    case 'MFA_REQUIRED': case 'MFA_PROOF_INVALID': return 'PROOF_INVALID';
    case 'TRANSITION_KEY_REUSED': return 'KEY_REUSED';
    case 'TRANSITION_LIABILITY_MISMATCH': return 'MISMATCH';
    default: return error.status === 403 ? 'OWNER_REQUIRED' : 'FAILED';
  }
}

export async function previewTransitionAction(programmeId: string): Promise<TransitionResult<{ preview: TransitionPreviewView }>> {
  const business = await getActiveBusiness();
  if (!business) return { ok: false, code: 'NO_BUSINESS' };
  if (!UUID.test(programmeId)) return { ok: false, code: 'INVALID' };
  try {
    return { ok: true, preview: await apiFetch<TransitionPreviewView>(`/loyalty/programmes/${programmeId}/transition/preview`, { method: 'POST', businessId: business.id, body: '{}' }) };
  } catch (error) { return { ok: false, code: translate(error) }; }
}

export async function enrolSecondFactorAction(password: string): Promise<TransitionResult<{ secret: string; otpauthUri: string }>> {
  if (typeof password !== 'string' || password.length === 0 || password.length > 256) return { ok: false, code: 'INVALID' };
  try {
    const r = await apiFetch<{ secret: string; otpauthUri: string }>('/staff-mfa/totp/enrol', { method: 'POST', body: JSON.stringify({ password }) });
    return { ok: true, secret: r.secret, otpauthUri: r.otpauthUri };
  } catch (error) { return { ok: false, code: translate(error) }; }
}

export async function activateSecondFactorAction(code: string): Promise<TransitionResult> {
  if (!/^\d{6}$/.test(code)) return { ok: false, code: 'INVALID' };
  try {
    await apiFetch('/staff-mfa/totp/activate', { method: 'POST', body: JSON.stringify({ code }) });
    return { ok: true };
  } catch (error) { return { ok: false, code: translate(error) }; }
}

/** Password + authenticator code for ONE previewed digest; returns the one-time proof (kept in memory by the dialog, never persisted). */
export async function confirmSecondFactorAction(input: { programmeId: string; impactDigest: string; password: string; code: string }): Promise<TransitionResult<{ proof: string }>> {
  const business = await getActiveBusiness();
  if (!business) return { ok: false, code: 'NO_BUSINESS' };
  if (!UUID.test(input.programmeId) || !DIGEST.test(input.impactDigest) || !/^\d{6}$/.test(input.code) || !input.password || input.password.length > 256) return { ok: false, code: 'INVALID' };
  try {
    const r = await apiFetch<{ proof: string }>(`/loyalty/programmes/${input.programmeId}/transition/mfa`, {
      method: 'POST', businessId: business.id, body: JSON.stringify({ impactDigest: input.impactDigest, password: input.password, code: input.code }),
    });
    return { ok: true, proof: r.proof };
  } catch (error) { return { ok: false, code: translate(error) }; }
}

export async function executeTransitionAction(input: { programmeId: string; impactDigest: string; idempotencyKey: string; proof: string; ownerAcknowledged: boolean }): Promise<TransitionResult<{ replayed: boolean }>> {
  const business = await getActiveBusiness();
  if (!business) return { ok: false, code: 'NO_BUSINESS' };
  if (!UUID.test(input.programmeId) || !DIGEST.test(input.impactDigest) || !/^[A-Za-z0-9._:-]{8,100}$/.test(input.idempotencyKey) || !UUID.test(input.proof)) return { ok: false, code: 'INVALID' };
  try {
    const r = await apiFetch<{ replayed: boolean }>(`/loyalty/programmes/${input.programmeId}/transition`, {
      method: 'POST', businessId: business.id, headers: { 'X-Mfa-Proof': input.proof },
      body: JSON.stringify({ idempotencyKey: input.idempotencyKey, ownerAcknowledged: input.ownerAcknowledged, impactDigest: input.impactDigest }),
    });
    revalidatePath('/dashboard/loyalty/programme');
    revalidatePath('/dashboard/loyalty');
    return { ok: true, replayed: r.replayed };
  } catch (error) { return { ok: false, code: translate(error) }; }
}
