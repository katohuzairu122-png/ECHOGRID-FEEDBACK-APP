import { safeCustomerAuthPath, safeInternalPath } from '@/lib/safe-redirect';

/**
 * CX-28: where a person goes after the unified sign-in. Decided on the SERVER from which credentials were actually verified
 * (never from a role the browser claims). A requested return path is honoured only when it belongs to the workspace that was
 * actually authenticated, so a customer session can never be sent to the business area (or the reverse) and an open redirect
 * is impossible (`safeInternalPath` accepts only same-site relative paths).
 */
export const ACCOUNT_CHOOSER_PATH = '/account/choose';
export const BUSINESS_HOME = '/dashboard';
export const CUSTOMER_HOME = '/loyalty/dashboard/loyalties';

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

/**
 * Null when nobody authenticated (the caller shows the generic failure instead of routing).
 * `chosenRole` is the entry the person already picked on the sign-in chooser (LOGIN-CHOOSER-01). It only decides between workspaces whose
 * credentials BOTH verified, so a person who chose "business" and then proved a business credential is not asked to choose again.
 * It never grants anything: a workspace is reachable only when its own credential verified.
 */
export function postSignInRoute(outcome: SignInOutcome, requestedNext: unknown, chosenRole: 'business' | 'customer' | null = null): string | null {
  const next = safeInternalPath(requestedNext, '');
  const customerRoute = () => (next && isCustomerDestination(next) ? safeCustomerAuthPath(next) : CUSTOMER_HOME);
  const businessRoute = () => (next && isBusinessDestination(next) ? next : BUSINESS_HOME);
  if (outcome.business && outcome.customer) {
    if (chosenRole === 'business') return businessRoute();
    if (chosenRole === 'customer') return customerRoute();
    // Both workspaces were verified and no entry was chosen: let the person choose, keeping a safe return path for whichever they pick.
    return next ? `${ACCOUNT_CHOOSER_PATH}?next=${encodeURIComponent(next)}` : ACCOUNT_CHOOSER_PATH;
  }
  // A contextual enrolment destination (business QR) is kept for a customer; anything else opens the My Loyalty homepage.
  if (outcome.customer) return customerRoute();
  if (outcome.business) return businessRoute();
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
