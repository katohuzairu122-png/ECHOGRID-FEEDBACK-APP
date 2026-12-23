'use server';

import { revalidatePath } from 'next/cache';
import { apiFetch, ApiError } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { canModerate, moderationPath, reasons } from '../moderation';

export interface CampaignDecisionState { ok?: true; error?: 'failed' | 'forbidden' | 'conflict' }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * TCSA-09D: one platform decision on a community or network campaign. The API owns every rule (admin role, `network:moderate`, publisher can never review,
 * one decision per reviewer, two approvers for a network release); this only forwards an approve or reject with a reason code from the fixed list.
 */
export async function decideCampaignAction(_previous: CampaignDecisionState, form: FormData): Promise<CampaignDecisionState> {
  const id = String(form.get('id') ?? '');
  const decision = String(form.get('decision') ?? '');
  const reasonCode = String(form.get('reasonCode') ?? '');
  if (!UUID.test(id) || (decision !== 'approve' && decision !== 'reject') || !(reasons as readonly string[]).includes(reasonCode)) return { error: 'failed' };
  try {
    if (!canModerate(await getCurrentUser())) return { error: 'forbidden' };
    await apiFetch(`/platform/tcsa-reviews/${id}/decision`, { method: 'POST', cache: 'no-store', body: JSON.stringify({ decision, reasonCode }) });
    revalidatePath(`${moderationPath}/campaigns`);
    return { ok: true };
  } catch (error) {
    rethrowControlFlow(error);
    if (error instanceof ApiError && (error.status === 401 || error.status === 403)) return { error: 'forbidden' };
    if (error instanceof ApiError && error.status === 409) return { error: 'conflict' };
    return { error: 'failed' };
  }
}
