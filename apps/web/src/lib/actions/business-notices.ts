'use server';

import { revalidatePath } from 'next/cache';
import { ApiError, apiFetch } from '@/lib/api-client';
import { getActiveBusiness } from '@/lib/business';
import { APPEAL_MAX } from '@/lib/business-notices-view';

export interface AppealState { ok?: boolean; error?: 'already' | 'expired' | 'invalid' | 'forbidden' | 'failed' }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Appeal one moderation notice. The API enforces the one-appeal limit, the deadline and tenancy (another business's notice reads as not found);
 * this action only forwards the statement and maps the stable error codes. It can never bypass a server limit.
 */
export async function appealNoticeAction(_prev: AppealState, form: FormData): Promise<AppealState> {
  const business = await getActiveBusiness();
  if (!business) return { error: 'failed' };
  const id = String(form.get('id') ?? '');
  const statement = String(form.get('statement') ?? '').trim();
  if (!UUID.test(id) || statement === '' || [...statement].length > APPEAL_MAX) return { error: 'invalid' };
  try {
    await apiFetch(`/network/business-posts/notices/${id}/appeal`, { method: 'POST', businessId: business.id, body: JSON.stringify({ statement }) });
    revalidatePath('/dashboard/community/notices');
    return { ok: true };
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.code === 'APPEAL_ALREADY_FILED') return { error: 'already' };
      if (error.code === 'APPEAL_DEADLINE_PASSED') return { error: 'expired' };
      if (error.status === 403) return { error: 'forbidden' };
      if (error.status === 400) return { error: 'invalid' };
    }
    return { error: 'failed' };
  }
}
