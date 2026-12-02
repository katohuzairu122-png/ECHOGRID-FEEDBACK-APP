import 'server-only';
import type { LinkedAccountDto } from '@echo-grid-feedback/shared-types';
import { apiFetch } from '@/lib/api-client';
import { customerApiFetch } from '@/lib/customer-api-client';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';

/**
 * The signed-in person's link status, or null when it cannot be read (for example while linking is not available yet). Pages
 * hide the "Linked accounts" card on null, so an unavailable link service never breaks the profile or settings screen. A 401
 * still redirects to sign-in: control-flow errors are never swallowed.
 */
export async function loadCustomerLinkStatus(): Promise<LinkedAccountDto | null> {
  try {
    return await customerApiFetch<LinkedAccountDto>('/customer-identity-links');
  } catch (error) {
    rethrowControlFlow(error);
    return null;
  }
}

export async function loadBusinessLinkStatus(): Promise<LinkedAccountDto | null> {
  try {
    return await apiFetch<LinkedAccountDto>('/identity-links');
  } catch (error) {
    rethrowControlFlow(error);
    return null;
  }
}
