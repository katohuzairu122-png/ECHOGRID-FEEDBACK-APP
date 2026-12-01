'use server';

import { isCustomerEmailAuthWebEnabled } from '@/lib/customer-email-auth-client';
import { refuseOnCashierHost } from '@/lib/cashier/host-guard';
import { attemptBusinessSignIn, attemptCustomerEmailSignIn, type AttemptResult } from '@/lib/auth/sign-in-attempts';
import { postSignInRoute } from '@/lib/auth/post-sign-in-route';

/**
 * CX-25/26: the one public sign-in. Errors are CODES the screen translates. A failed sign-in is always the same generic
 * `invalid_credentials`, whichever domains exist for the email, so the form cannot be used to learn which accounts exist.
 * On success the route is decided on the server from the credentials that actually verified (see postSignInRoute).
 */
export type UnifiedSignInErrorCode = 'invalid_credentials' | 'rate_limited' | 'unavailable';

export interface UnifiedSignInState {
  error?: UnifiedSignInErrorCode;
  success?: boolean;
  /** Same-site path the browser then loads as a fresh document (cookies were just set). */
  next?: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function combineAttempts(results: readonly AttemptResult[]): UnifiedSignInErrorCode {
  if (results.includes('rate_limited')) return 'rate_limited';
  if (results.includes('unavailable')) return 'unavailable';
  return 'invalid_credentials';
}

export async function unifiedSignInAction(_prev: UnifiedSignInState, formData: FormData): Promise<UnifiedSignInState> {
  // The cashier-only origin has its own sign-in; this one never runs there.
  await refuseOnCashierHost();
  const email = String(formData.get('email') ?? '').trim().toLowerCase();
  const password = String(formData.get('password') ?? '');
  if (!EMAIL.test(email) || password.length === 0) return { error: 'invalid_credentials' };

  // Both attempts run together so the response time does not reveal which domain answered.
  const [business, customer] = await Promise.all([
    attemptBusinessSignIn(email, password),
    isCustomerEmailAuthWebEnabled() ? attemptCustomerEmailSignIn(email, password) : Promise.resolve<AttemptResult>('invalid'),
  ]);

  const next = postSignInRoute({ business: business === 'ok', customer: customer === 'ok' }, formData.get('next'));
  if (next) return { success: true, next };
  return { error: combineAttempts([business, customer]) };
}
