'use server';

import { apiFetch, ApiError } from '@/lib/api-client';

export type StaffInvitationErrorCode = 'invalid' | 'alreadyStaff' | 'unavailable' | 'signIn';
export type AcceptStaffInvitationState = { accepted?: boolean; errorCode?: StaffInvitationErrorCode };

const TOKEN_PATTERN = /^psi_[A-Za-z0-9_-]{43}$/;

/**
 * MASTER-01 (TENTASHIP-OD-MASTER-02). Accepts a platform staff invitation for the signed-in, verified account. The token is an
 * argument (never a URL, never logged here); the API answers every unusable token with the same generic 404, so no state is revealed.
 */
export async function acceptStaffInvitationAction(token: string, _previous: AcceptStaffInvitationState): Promise<AcceptStaffInvitationState> {
  if (!TOKEN_PATTERN.test(token)) return { errorCode: 'invalid' };
  try {
    await apiFetch('/platform/staff/invitations/accept', { method: 'POST', body: JSON.stringify({ token }) });
    return { accepted: true };
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.code === 'ALREADY_STAFF') return { errorCode: 'alreadyStaff' };
      if (error.status === 401) return { errorCode: 'signIn' };
      if (error.status === 404 || error.status === 400) return { errorCode: 'invalid' };
    }
    return { errorCode: 'unavailable' };
  }
}
