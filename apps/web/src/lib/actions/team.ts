'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { apiFetch, ApiError } from '@/lib/api-client';
import { getActiveBusiness } from '@/lib/business';
import { ACTIVE_BUSINESS_COOKIE } from '@/lib/cookies';

type TeamError = 'noBusiness' | 'invalid' | 'notAllowed' | 'limitReached' | 'notFound' | 'conflict' | 'failed';
type TeamSuccess = 'invited' | 'resent' | 'cancelled' | 'revoked';
export type TeamActionState = { error?: TeamError; success?: TeamSuccess };

function teamError(error: unknown): TeamError {
  if (!(error instanceof ApiError)) return 'failed';
  if (error.code === 'TEAM_LIMIT_REACHED') return 'limitReached';
  if (error.status === 401 || error.status === 403) return 'notAllowed';
  if (error.status === 404) return 'notFound';
  if (error.status === 409) return 'conflict';
  if (error.status === 400 || error.status === 422) return 'invalid';
  return 'failed';
}
const teamPath = '/dashboard/settings/team';

export async function inviteTeamMemberAction(_state: TeamActionState, formData: FormData): Promise<TeamActionState> {
  const business = await getActiveBusiness();
  if (!business) return { error: 'noBusiness' };
  try {
    await apiFetch('/team/invitations', { method: 'POST', businessId: business.id, body: JSON.stringify({ email: String(formData.get('email') ?? ''), roleId: String(formData.get('roleId') ?? ''), branchId: String(formData.get('branchId') ?? '') || null }) });
    revalidatePath(teamPath);
    return { success: 'invited' };
  } catch (error) { return { error: teamError(error) }; }
}

async function mutate(path: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown) {
  const business = await getActiveBusiness();
  if (!business) throw new Error('No active business.');
  await apiFetch(path, { method, businessId: business.id, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  revalidatePath(teamPath);
}

async function mutateWithState(
  path: string,
  method: 'POST' | 'DELETE',
  success: TeamSuccess,
): Promise<TeamActionState> {
  try {
    await mutate(path, method);
    return { success };
  } catch (error) {
    return { error: teamError(error) };
  }
}

export async function resendInvitationAction(id: string, _state: TeamActionState) {
  return mutateWithState(`/team/invitations/${id}/resend`, 'POST', 'resent');
}
export async function cancelInvitationAction(id: string, _state: TeamActionState) {
  return mutateWithState(`/team/invitations/${id}`, 'DELETE', 'cancelled');
}
export async function revokeTeamAccessAction(id: string, _state: TeamActionState) {
  return mutateWithState(`/team/members/${id}`, 'DELETE', 'revoked');
}
export async function updateTeamAccessAction(id: string, _state: TeamActionState, formData: FormData): Promise<TeamActionState> {
  try {
    await mutate(`/team/members/${id}`, 'PATCH', { roleId: String(formData.get('roleId') ?? ''), branchId: String(formData.get('branchId') ?? '') || null });
    return {};
  } catch (error) {
    return { error: teamError(error) };
  }
}
export type AcceptInvitationState = { errorCode?: 'emailMismatch' | 'invalid' | 'unavailable' };

export async function acceptInvitationAction(
  token: string,
  _prevState: AcceptInvitationState,
): Promise<AcceptInvitationState> {
  let accepted: { businessId: string };
  try {
    accepted = await apiFetch<{ businessId: string }>('/team/invitations/accept', {
      method: 'POST',
      body: JSON.stringify({ token }),
    });
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.code === 'INVITATION_EMAIL_MISMATCH') return { errorCode: 'emailMismatch' };
      if (error.code === 'INVITATION_INVALID' || error.code === 'INVITATION_ALREADY_USED' || error.status === 400) {
        return { errorCode: 'invalid' };
      }
    }
    return { errorCode: 'unavailable' };
  }

  (await cookies()).set(ACTIVE_BUSINESS_COOKIE, accepted.businessId, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 365 * 24 * 60 * 60,
  });
  revalidatePath('/dashboard', 'layout');
  redirect('/dashboard');
}
