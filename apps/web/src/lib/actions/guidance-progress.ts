'use server';

import { guidanceProgressSchema, type GuidanceProgress, type GuidanceProgressDto } from '@echo-grid-feedback/shared-types';
import { API_BASE_URL, apiFetch, parseEnvelope } from '@/lib/api-client';
import { getActiveBusinessQuiet } from '@/lib/business';
import { getCustomerToken } from '@/lib/customer-session';
import { isImpersonating } from '@/lib/session';
import type { GuidanceWorkspace } from '@/lib/guidance/registry';

/**
 * UGS-02: read and save the signed-in account's own guidance progress. Background helpers: any failure (signed out, offline, an older
 * API) returns null and the browser copy keeps working, so a person is never interrupted. The business is the active one the server
 * already resolves; the customer is the session's own. Nothing here accepts an account, business or customer id from the browser, and an
 * administrator viewing as someone else never writes.
 */
export type SaveGuidanceResult = GuidanceProgressDto & { saved: boolean };

async function customerCall<T>(init: RequestInit): Promise<T | null> {
  const token = await getCustomerToken();
  if (!token) return null;
  const response = await fetch(API_BASE_URL + '/api/v1/customer-guidance-progress', {
    ...init, cache: 'no-store', headers: { Authorization: 'Bearer ' + token, 'content-type': 'application/json' },
  });
  return response.ok ? parseEnvelope<T>(response) : null;
}

async function staffCall<T>(init: RequestInit, write: boolean): Promise<T | null> {
  if (write && (await isImpersonating())) return null;
  const business = await getActiveBusinessQuiet();
  if (!business) return null;
  return apiFetch<T>('/staff-guidance-progress', { ...init, cache: 'no-store', businessId: business.id, headers: { 'content-type': 'application/json' } });
}

export async function loadGuidanceProgressAction(workspace: GuidanceWorkspace): Promise<GuidanceProgressDto | null> {
  try {
    return workspace === 'customer' ? await customerCall<GuidanceProgressDto>({ method: 'GET' }) : await staffCall<GuidanceProgressDto>({ method: 'GET' }, false);
  } catch {
    return null;
  }
}

export async function saveGuidanceProgressAction(workspace: GuidanceWorkspace, state: GuidanceProgress, baseRevision: number | null): Promise<SaveGuidanceResult | null> {
  const parsed = guidanceProgressSchema.safeParse(state);
  if (!parsed.success || (baseRevision !== null && (!Number.isInteger(baseRevision) || baseRevision < 1))) return null;
  const init = { method: 'PUT', body: JSON.stringify({ state: parsed.data, baseRevision }) };
  try {
    return workspace === 'customer' ? await customerCall<SaveGuidanceResult>(init) : await staffCall<SaveGuidanceResult>(init, true);
  } catch {
    return null;
  }
}
