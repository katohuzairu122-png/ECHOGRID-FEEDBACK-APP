'use server';

import { revalidatePath } from 'next/cache';
import { ApiError } from '@/lib/api-error';
import { apiFetch } from '@/lib/api-client';
import { getActiveBusiness } from '@/lib/business';

export interface IntegrationActionState {
  /** A stable code the screen translates; never raw server text. */
  errorCode?: 'NO_BUSINESS' | 'UNAVAILABLE' | 'INVALID' | 'SECRET_SHAPED' | 'NOT_ALLOWED' | 'CONFIRM_REQUIRED' | 'FAILED';
  done?: 'connect_sandbox' | 'request_activation' | 'test' | 'disable' | 'disconnect';
  testOk?: boolean;
  testDetail?: string;
}

const PATH = '/dashboard/loyalty/integrations';
const SLUG = { connect_sandbox: 'connect-sandbox', request_activation: 'request-activation', test: 'test', disable: 'disable', disconnect: 'disconnect' } as const;
type Intent = keyof typeof SLUG;

function fail(error: unknown): IntegrationActionState {
  if (error instanceof ApiError) {
    if (error.status === 404) return { errorCode: 'UNAVAILABLE' };
    if (error.status === 422 && error.code === 'INTEGRATION_CREDENTIAL_REF_INVALID') return { errorCode: 'SECRET_SHAPED' };
    if (error.status === 422 || error.status === 400) return { errorCode: 'INVALID' };
    if (error.status === 403 || error.status === 409) return { errorCode: 'NOT_ALLOWED' };
  }
  return { errorCode: 'FAILED' };
}

/** One action for the integrations screen. A credential REFERENCE NAME is sent for `request_activation` only; the server refuses anything that looks like a secret. Disable and disconnect need confirm=yes. */
export async function integrationAction(_prev: IntegrationActionState, formData: FormData): Promise<IntegrationActionState> {
  const business = await getActiveBusiness();
  if (!business) return { errorCode: 'NO_BUSINESS' };
  const intent = String(formData.get('intent') ?? '') as Intent;
  const providerId = String(formData.get('providerId') ?? '');
  if (!(intent in SLUG) || !/^[a-z][a-z0-9_]{1,39}$/.test(providerId)) return { errorCode: 'INVALID' };
  if ((intent === 'disable' || intent === 'disconnect') && formData.get('confirm') !== 'yes') return { errorCode: 'CONFIRM_REQUIRED' };
  const body: Record<string, string> = {};
  if (intent === 'request_activation') {
    const ref = String(formData.get('credentialRef') ?? '').trim();
    if (!ref) return { errorCode: 'INVALID' };
    body.credentialRef = ref;
  }
  try {
    const res = await apiFetch<{ ok?: boolean; detail?: string }>(`/integrations/${providerId}/${SLUG[intent]}`, { businessId: business.id, method: 'POST', body: JSON.stringify(body) });
    revalidatePath(PATH);
    return intent === 'test' ? { done: intent, testOk: res.ok === true, testDetail: typeof res.detail === 'string' ? res.detail : 'UNKNOWN' } : { done: intent };
  } catch (error) {
    return fail(error);
  }
}
