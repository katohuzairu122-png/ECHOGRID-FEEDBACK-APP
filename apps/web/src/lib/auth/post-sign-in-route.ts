import { safeCustomerAuthPath, safeInternalPath } from '@/lib/safe-redirect';

/**
 * CX-28: where a person goes after the unified sign-in. Decided on the SERVER from which credentials were actually verified
 * (never from a role the browser claims). A requested return path is honoured only when it belongs to the workspace that was
 * actually authenticated, so a customer session can never be sent to the business area (or the reverse) and an open redirect
 * is impossible (`safeInternalPath` accepts only same-site relative paths).
 */
export const ACCOUNT_CHOOSER_PATH = '/account/choose';
export const BUSINESS_HOME = '/dashboard';
export const CUSTOMER_HOME = '/loyalty/dashboard/community';

export interface SignInOutcome {
  /** The business (staff) credential for this email and password was verified. */
  business: boolean;
  /** The customer credential for this email and password was verified. */
  customer: boolean;
}

/** Customer-side destinations: the loyalty app, which includes the business-QR enrolment landing (`/loyalty/<token>`). Same rule as safeCustomerAuthPath. */
export function isCustomerDestination(path: string): boolean {
  return path.startsWith('/loyalty/');
}

export function isBusinessDestination(path: string): boolean {
  return path === '/dashboard' || path.startsWith('/dashboard/') || path.startsWith('/dashboard?');
}

/** Null when nobody authenticated (the caller shows the generic failure instead of routing). */
export function postSignInRoute(outcome: SignInOutcome, requestedNext: unknown): string | null {
  const next = safeInternalPath(requestedNext, '');
  if (outcome.business && outcome.customer) {
    // Both workspaces were verified: let the person choose, keeping a safe return path for whichever they pick.
    return next ? `${ACCOUNT_CHOOSER_PATH}?next=${encodeURIComponent(next)}` : ACCOUNT_CHOOSER_PATH;
  }
  if (outcome.customer) {
    // A contextual enrolment destination (business QR) is kept; anything else opens the Community homepage.
    return next && isCustomerDestination(next) ? safeCustomerAuthPath(next) : CUSTOMER_HOME;
  }
  if (outcome.business) {
    return next && isBusinessDestination(next) ? next : BUSINESS_HOME;
  }
  return null;
}

/** For the chooser: where each button leads, given the same optional return path. */
export function chooserDestinations(requestedNext: unknown): { customer: string; business: string } {
  const next = safeInternalPath(requestedNext, '');
  return {
    customer: next && isCustomerDestination(next) ? safeCustomerAuthPath(next) : CUSTOMER_HOME,
    business: next && isBusinessDestination(next) ? next : BUSINESS_HOME,
  };
}
