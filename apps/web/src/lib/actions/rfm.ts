'use server';

import { revalidatePath } from 'next/cache';
import { ApiError } from '@/lib/api-error';
import { apiFetch } from '@/lib/api-client';
import { getActiveBusiness } from '@/lib/business';
import { buildRfmConfigFromForm, type RfmSegment } from '@/lib/rfm';

export interface RfmState {
  /** A stable code the screen translates; never raw server text. */
  errorCode?: 'NO_BUSINESS' | 'UNAVAILABLE' | 'INVALID' | 'NOT_ALLOWED' | 'CONFIRM_REQUIRED' | 'FAILED';
  saved?: 'draft' | 'activated' | 'archived';
  preview?: Record<RfmSegment, number>;
  /** Plain text from the API's own validation, shown only for INVALID. */
  detail?: string;
}

const BASE = '/customer-intelligence/rfm';
const PATH = '/dashboard/loyalty/segments';

function fail(error: unknown): RfmState {
  if (error instanceof ApiError) {
    if (error.status === 404) return { errorCode: 'UNAVAILABLE' };
    if (error.status === 422 || error.status === 400) return { errorCode: 'INVALID', detail: error.message };
    if (error.status === 403 || error.status === 409) return { errorCode: 'NOT_ALLOWED', detail: error.message };
  }
  return { errorCode: 'FAILED' };
}

/** One action for the segment screen. `intent`: preview | create | activate | archive. The API validates every configuration and owns the lifecycle rules; activation and archiving need confirm=yes. */
export async function rfmAction(_prev: RfmState, formData: FormData): Promise<RfmState> {
  const business = await getActiveBusiness();
  if (!business) return { errorCode: 'NO_BUSINESS' };
  const intent = String(formData.get('intent') ?? '');
  const id = String(formData.get('configId') ?? '');
  const opts = { businessId: business.id, method: 'POST' as const };
  try {
    if (intent === 'preview') {
      const counts = await apiFetch<{ counts: Record<RfmSegment, number> }>(`${BASE}/preview`, { ...opts, body: JSON.stringify({ config: buildRfmConfigFromForm(formData) }) });
      return { preview: counts.counts };
    }
    if (intent === 'create') {
      await apiFetch(`${BASE}/configs`, { ...opts, body: JSON.stringify({ config: buildRfmConfigFromForm(formData) }) });
      revalidatePath(PATH);
      return { saved: 'draft' };
    }
    if (intent === 'activate' || intent === 'archive') {
      if (formData.get('confirm') !== 'yes') return { errorCode: 'CONFIRM_REQUIRED' };
      await apiFetch(`${BASE}/configs/${encodeURIComponent(id)}/${intent}`, { ...opts, body: JSON.stringify({ confirm: true }) });
      revalidatePath(PATH);
      return { saved: intent === 'activate' ? 'activated' : 'archived' };
    }
    return { errorCode: 'FAILED' };
  } catch (error) {
    return fail(error);
  }
}
