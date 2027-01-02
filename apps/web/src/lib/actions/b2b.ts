'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { ApiError, apiFetch } from '@/lib/api-client';
import { getActiveBusiness } from '@/lib/business';

async function post<T = unknown>(
  path: string,
  businessId: string,
  body?: unknown,
  headers?: Record<string, string>,
): Promise<T> {
  return apiFetch<T>(path, {
    method: 'POST',
    businessId,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    ...(headers ? { headers } : {}),
  });
}

export async function acceptB2bParticipationTermsAction(
  version: string,
  formData: FormData,
): Promise<void> {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  if (formData.get('consent') !== version) {
    redirect('/dashboard/network/settings?error=terms-consent-required');
  }
  let receipt: { acceptanceRef: string };
  try {
    receipt = await post<{ acceptanceRef: string }>(
      '/b2b/participation/terms/accept',
      business.id,
      { version },
    );
  } catch {
    redirect('/dashboard/network/settings?error=terms-acceptance-failed');
  }
  revalidatePath('/dashboard/network', 'layout');
  redirect(`/dashboard/network/settings?acceptanceRef=${encodeURIComponent(receipt.acceptanceRef)}`);
}

export async function createB2bRequestAction(
  targetHandle: string,
  formData: FormData,
): Promise<void> {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const reason = String(formData.get('reason') ?? '').trim();
  try {
    await post(
      '/b2b/partnership-requests',
      business.id,
      { targetHandle, reason },
      { 'Idempotency-Key': crypto.randomUUID() },
    );
  } catch (error) {
    const code = error instanceof ApiError ? (error.code ?? 'failed') : 'failed';
    redirect(`/dashboard/network?error=${encodeURIComponent(code)}`);
  }
  revalidatePath('/dashboard/network', 'layout');
  redirect('/dashboard/network/partnerships?updated=1'); // UWS-05 FINISH: the new request is listed under Partnerships
}

export async function setB2bResearchInvitationPreferenceAction(
  action: 'opt-in' | 'withdraw',
  formData: FormData,
): Promise<void> {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  if (action === 'opt-in' && formData.get('consent') !== 'b2b-research-invitations-v1') {
    redirect('/dashboard/network/collaboration?error=research-consent-required');
  }
  try {
    await post(
      `/b2b/research/preference/${action}`,
      business.id,
      action === 'opt-in' ? { consentVersion: 'b2b-research-invitations-v1' } : undefined,
    );
  } catch {
    redirect('/dashboard/network/collaboration?error=research-preference-failed');
  }
  revalidatePath('/dashboard/network', 'layout');
  redirect('/dashboard/network/collaboration?updated=1');
}

export async function submitB2bResearchResponseAction(
  requestId: string,
  formData: FormData,
): Promise<void> {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  if (formData.get('consent') !== 'b2b-research-response-v1') {
    redirect('/dashboard/network/collaboration?error=research-response-consent-required');
  }
  const answers: Record<string, string | number | boolean> = {};
  for (const [name, raw] of formData.entries()) {
    if (typeof raw !== 'string') continue;
    const separator = name.indexOf(':');
    if (separator < 1) continue;
    const kind = name.slice(0, separator);
    const key = name.slice(separator + 1);
    if (!key || !raw) continue;
    if (Object.hasOwn(answers, key)) redirect('/dashboard/network/collaboration?error=research-response-invalid');
    if (kind === 'rating') {
      const rating = Number(raw);
      if (!Number.isInteger(rating)) redirect('/dashboard/network/collaboration?error=research-response-invalid');
      answers[key] = rating;
    } else if (kind === 'boolean') {
      if (raw !== 'true' && raw !== 'false')
        redirect('/dashboard/network/collaboration?error=research-response-invalid');
      answers[key] = raw === 'true';
    } else if (kind === 'choice') {
      answers[key] = raw;
    }
  }
  try {
    await post(`/b2b/research/requests/${requestId}/responses`, business.id, {
      consentVersion: 'b2b-research-response-v1',
      answers,
    });
  } catch (error) {
    const code = error instanceof ApiError ? (error.code ?? 'failed') : 'failed';
    redirect(`/dashboard/network/collaboration?error=${encodeURIComponent(code)}`);
  }
  revalidatePath('/dashboard/network', 'layout');
  redirect('/dashboard/network/collaboration?updated=1');
}

export async function withdrawB2bResearchResponseAction(requestId: string): Promise<void> {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  try {
    await post(`/b2b/research/requests/${requestId}/responses/withdraw`, business.id);
  } catch (error) {
    const code = error instanceof ApiError ? (error.code ?? 'failed') : 'failed';
    redirect(`/dashboard/network/collaboration?error=${encodeURIComponent(code)}`);
  }
  revalidatePath('/dashboard/network', 'layout');
  redirect('/dashboard/network/collaboration?updated=1');
}

export async function setB2bPartnerMarketingPreferenceAction(
  partnershipId: string,
  action: 'opt-in' | 'withdraw',
  formData: FormData,
): Promise<void> {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  if (action === 'opt-in' && formData.get('consent') !== 'b2b-partner-marketing-nonfinancial-v1') {
    redirect(`/dashboard/network/${partnershipId}?error=marketing-consent-required`);
  }
  try {
    await post(
      `/b2b/partnerships/${partnershipId}/marketing-preference/${action}`,
      business.id,
      action === 'opt-in' ? { consentVersion: 'b2b-partner-marketing-nonfinancial-v1' } : undefined,
    );
  } catch {
    redirect(`/dashboard/network/${partnershipId}?error=marketing-preference-failed`);
  }
  revalidatePath(`/dashboard/network/${partnershipId}`);
  redirect(`/dashboard/network/${partnershipId}?updated=1`);
}

export async function b2bRequestAction(
  action: 'accept' | 'reject' | 'cancel',
  requestId: string,
): Promise<void> {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  try {
    await post(`/b2b/partnership-requests/${requestId}/${action}`, business.id, {});
  } catch {
    redirect('/dashboard/network/partnerships?error=action-failed');
  }
  revalidatePath('/dashboard/network', 'layout');
  redirect('/dashboard/network/partnerships?updated=1');
}

export async function terminateB2bPartnershipAction(partnershipId: string): Promise<void> {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  try {
    await post(`/b2b/partnerships/${partnershipId}/terminate`, business.id);
  } catch {
    redirect('/dashboard/network/partnerships?error=action-failed');
  }
  revalidatePath('/dashboard/network', 'layout');
  redirect('/dashboard/network/partnerships?updated=1');
}

export async function markB2bNotificationReadAction(notificationId: string): Promise<void> {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  try {
    await post(`/b2b/notifications/${notificationId}/read`, business.id);
  } catch {
    redirect('/dashboard/network/notifications?error=action-failed');
  }
  revalidatePath('/dashboard/network', 'layout');
  redirect('/dashboard/network/notifications?updated=1');
}

export async function reportB2bItemAction(
  targetBusinessId: string,
  resourceType: 'business' | 'message' | 'proposal' | 'request' | 'partnership',
  resourceId: string,
  formData: FormData,
): Promise<void> {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  try {
    await post('/b2b/reports', business.id, {
      targetBusinessId,
      resourceType,
      resourceId,
      reasonCode: String(formData.get('reasonCode') ?? 'other'),
      details: String(formData.get('details') ?? ''),
    });
  } catch {
    redirect('/dashboard/network?error=report-failed');
  }
  revalidatePath('/dashboard/network', 'layout');
  redirect('/dashboard/network?updated=1');
}

export async function sendB2bMessageAction(
  partnershipId: string,
  formData: FormData,
): Promise<void> {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  try {
    await post(`/b2b/partnerships/${partnershipId}/messages`, business.id, {
      body: String(formData.get('body') ?? ''),
    });
  } catch {
    redirect(`/dashboard/network/${partnershipId}?error=message-failed`);
  }
  revalidatePath(`/dashboard/network/${partnershipId}`);
  redirect(`/dashboard/network/${partnershipId}?updated=1`);
}

export async function createB2bProposalAction(
  partnershipId: string,
  formData: FormData,
): Promise<void> {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  try {
    await post(`/b2b/partnerships/${partnershipId}/proposals`, business.id, {
      title: String(formData.get('title') ?? ''),
      description: String(formData.get('description') ?? ''),
    });
  } catch {
    redirect(`/dashboard/network/${partnershipId}?error=proposal-failed`);
  }
  revalidatePath(`/dashboard/network/${partnershipId}`);
  redirect(`/dashboard/network/${partnershipId}?updated=1`);
}

export async function b2bProposalAction(
  action: 'accept' | 'decline' | 'withdraw',
  proposalId: string,
  partnershipId: string,
): Promise<void> {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  try {
    await post(`/b2b/proposals/${proposalId}/${action}`, business.id);
  } catch {
    redirect(`/dashboard/network/${partnershipId}?error=action-failed`);
  }
  revalidatePath(`/dashboard/network/${partnershipId}`);
  redirect(`/dashboard/network/${partnershipId}?updated=1`);
}

export async function reviewB2bReportAction(
  reportId: string,
  status: 'reviewing' | 'resolved' | 'dismissed',
  formData: FormData,
): Promise<void> {
  try {
    await apiFetch(`/platform/b2b/reports/${reportId}/review`, {
      method: 'POST',
      body: JSON.stringify({ status, reason: String(formData.get('reason') ?? '') }),
    });
  } catch {
    redirect('/platform/business-network?error=review-failed');
  }
  revalidatePath('/platform/business-network');
  redirect('/platform/business-network?updated=1');
}

export async function moderateB2bParticipationAction(
  businessId: string,
  action: 'suspend' | 'reinstate',
  formData: FormData,
): Promise<void> {
  const reason = String(formData.get('reason') ?? '').trim();
  if (!reason) redirect('/platform/business-network/participations?error=reason-required');
  try {
    await apiFetch(`/platform/b2b/participations/${businessId}/${action}`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  } catch {
    redirect('/platform/business-network/participations?error=moderation-failed');
  }
  revalidatePath('/platform/business-network/participations');
  redirect('/platform/business-network/participations?updated=1');
}

export async function moderateB2bPartnershipAction(
  partnershipId: string,
  formData: FormData,
): Promise<void> {
  const action = String(formData.get('action') ?? '');
  const reason = String(formData.get('reason') ?? '').trim();
  const reportId = String(formData.get('reportId') ?? '').trim();
  if (!['suspend', 'reinstate', 'terminate'].includes(action) || !reason) {
    redirect(`/platform/business-network/partnerships/${partnershipId}?error=invalid-moderation`);
  }
  try {
    await apiFetch(`/platform/b2b/partnerships/${partnershipId}/moderate`, {
      method: 'POST',
      body: JSON.stringify({ action, reason, ...(reportId ? { relatedReportId: reportId } : {}) }),
    });
  } catch {
    redirect(`/platform/business-network/partnerships/${partnershipId}?error=moderation-failed`);
  }
  revalidatePath(`/platform/business-network/partnerships/${partnershipId}`);
  revalidatePath('/platform/business-network');
  redirect(`/platform/business-network/partnerships/${partnershipId}?updated=1`);
}
