import 'server-only';
import { API_BASE_URL } from '@/lib/api-client';
import { setSession } from '@/lib/session';
import { clientAttributionHeaders } from '@/lib/cashier/client-attribution';
import { callCustomerAuthApi } from '@/lib/customer-email-auth-client';
import { readRefreshResponse } from '@/lib/customer-session-bff';
import { setRotatingCustomerSession } from '@/lib/customer-session';

/**
 * CX-26: one independent credential attempt per authorization domain. Each attempt calls that domain's EXISTING endpoint with the
 * same email and password and, only if that domain's own credential verifies, sets that domain's own HttpOnly cookies. A
 * verified business credential never grants a customer session (or the reverse): the two results are independent. Nothing here
 * says which domain an email belongs to; the caller decides what to show from the combined result.
 */
export type AttemptResult = 'ok' | 'invalid' | 'rate_limited' | 'unavailable';

export async function attemptBusinessSignIn(email: string, password: string): Promise<AttemptResult> {
  try {
    const response = await fetch(`${API_BASE_URL}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(await clientAttributionHeaders()) },
      body: JSON.stringify({ email, password }),
      cache: 'no-store',
    });
    if (response.status === 429) return 'rate_limited';
    if (response.status >= 500) return 'unavailable';
    const result = (await response.json().catch(() => null)) as { success?: boolean; data?: { accessToken?: string; refreshToken?: string } } | null;
    if (!response.ok || !result?.success || !result.data?.accessToken || !result.data.refreshToken) return 'invalid';
    await setSession({ accessToken: result.data.accessToken, refreshToken: result.data.refreshToken });
    return 'ok';
  } catch {
    return 'unavailable';
  }
}

export async function attemptCustomerEmailSignIn(email: string, password: string): Promise<AttemptResult> {
  try {
    const reply = await callCustomerAuthApi('/customer-auth/email/login', { body: { email, password } });
    if (reply.status === 429) return 'rate_limited';
    if (reply.status >= 500) return 'unavailable';
    if (reply.status !== 200) return 'invalid';
    const credentials = readRefreshResponse(reply.body);
    if (!credentials) return 'unavailable';
    await setRotatingCustomerSession(credentials);
    return 'ok';
  } catch {
    return 'unavailable';
  }
}
