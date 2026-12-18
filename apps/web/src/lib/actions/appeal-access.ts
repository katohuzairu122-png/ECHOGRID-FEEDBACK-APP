'use server';

import 'server-only';
import { API_BASE_URL, parseEnvelope } from '@/lib/api-client';
import { ApiError } from '@/lib/api-error';
import { publicApiFetch } from '@/lib/public-api-client';

export type AppealAccessErrorCode = 'invalid' | 'unavailable' | 'rateLimited' | 'alreadyAppealed' | 'decided' | 'limit';
export type AppealSanction = { sanctionId: string; action: 'warning' | 'limit' | 'suspend' | 'ban'; reason: string; createdAt: string; appealId: string | null; appealStatus: 'submitted' | 'upheld' | 'overturned' | null; appealReviewReason: string | null };
export type AppealMessage = { id: string; author: 'customer' | 'staff'; body: string; createdAt: string };
export type AppealAccessResult<T> = { ok: true; data: T } | { ok: false; code: AppealAccessErrorCode };

const PHONE = /^\+[1-9]\d{6,14}$/;
const CODE = /^\d{4,8}$/;
const UUID = /^[0-9a-f-]{36}$/i;

function failure(error: unknown): { ok: false; code: AppealAccessErrorCode } {
  if (error instanceof ApiError) {
    if (error.status === 401 || error.status === 400 || error.status === 404) return { ok: false, code: 'invalid' };
    if (error.status === 429) return { ok: false, code: error.code === 'APPEAL_MESSAGE_LIMIT' ? 'limit' : 'rateLimited' };
    if (error.code === 'APPEAL_ALREADY_SUBMITTED') return { ok: false, code: 'alreadyAppealed' };
    if (error.code === 'APPEAL_ALREADY_DECIDED') return { ok: false, code: 'decided' };
  }
  return { ok: false, code: 'unavailable' };
}

/** MASTER-03E. The appeal credential is passed per call and never stored by the server; it is the only thing these actions send. */
async function authed<T>(path: string, token: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (init.body) headers.set('Content-Type', 'application/json');
  const response = await fetch(`${API_BASE_URL}/api/v1/customer-appeal-access${path}`, { ...init, headers, cache: 'no-store', signal: AbortSignal.timeout(15_000) });
  return parseEnvelope<T>(response);
}

export async function requestAppealCodeAction(phone: string): Promise<AppealAccessResult<null>> {
  if (!PHONE.test(phone)) return { ok: false, code: 'invalid' };
  try { await publicApiFetch('/customer-appeal-access/otp/request', { method: 'POST', body: JSON.stringify({ phone }) }); return { ok: true, data: null }; } catch (e) { return failure(e); }
}

export async function verifyAppealCodeAction(phone: string, code: string): Promise<AppealAccessResult<{ accessToken: string; status: 'suspended' | 'banned' }>> {
  if (!PHONE.test(phone) || !CODE.test(code)) return { ok: false, code: 'invalid' };
  try { return { ok: true, data: await publicApiFetch('/customer-appeal-access/otp/verify', { method: 'POST', body: JSON.stringify({ phone, code }) }) }; } catch (e) { return failure(e); }
}

export async function loadAppealStatusAction(token: string): Promise<AppealAccessResult<{ status: 'suspended' | 'banned'; sanctions: AppealSanction[] }>> {
  try { return { ok: true, data: await authed('/me', token) }; } catch (e) { return failure(e); }
}

export async function submitAppealAction(token: string, sanctionId: string, statement: string): Promise<AppealAccessResult<{ id: string }>> {
  if (!UUID.test(sanctionId) || statement.trim().length < 10 || statement.length > 1000) return { ok: false, code: 'invalid' };
  try { return { ok: true, data: await authed('/appeals', token, { method: 'POST', body: JSON.stringify({ sanctionId, statement }) }) }; } catch (e) { return failure(e); }
}

export async function loadAppealMessagesAction(token: string, appealId: string): Promise<AppealAccessResult<AppealMessage[]>> {
  if (!UUID.test(appealId)) return { ok: false, code: 'invalid' };
  try { return { ok: true, data: await authed(`/appeals/${appealId}/messages`, token) }; } catch (e) { return failure(e); }
}

export async function sendAppealMessageAction(token: string, appealId: string, body: string): Promise<AppealAccessResult<AppealMessage>> {
  if (!UUID.test(appealId) || body.trim().length < 1 || body.length > 1000) return { ok: false, code: 'invalid' };
  try { return { ok: true, data: await authed(`/appeals/${appealId}/messages`, token, { method: 'POST', body: JSON.stringify({ body }) }) }; } catch (e) { return failure(e); }
}

export async function signOutAppealAccessAction(token: string): Promise<void> {
  try { await authed('/logout', token, { method: 'POST' }); } catch { /* the credential is short-lived; the page discards it regardless */ }
}
