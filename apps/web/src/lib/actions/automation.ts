'use server';

import { revalidatePath } from 'next/cache';
import { ApiError } from '@/lib/api-error';
import { apiFetch } from '@/lib/api-client';
import { getActiveBusiness } from '@/lib/business';

export interface AutomationState {
  /** A stable code the screen translates; never raw server text. */
  errorCode?: 'NO_BUSINESS' | 'UNAVAILABLE' | 'INVALID' | 'NOT_ALLOWED' | 'LOOP' | 'CONFIRM_REQUIRED' | 'FAILED';
  done?: 'created' | 'enable' | 'pause' | 'archive' | 'cancel';
  /** Plain text from the API's own validation, shown only for INVALID. */
  detail?: string;
}

const PATH = '/dashboard/loyalty/automation';
const BASE = '/automation';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fail(error: unknown): AutomationState {
  if (error instanceof ApiError) {
    if (error.status === 404) return { errorCode: 'UNAVAILABLE' };
    if (error.status === 422 || error.status === 400) return { errorCode: 'INVALID', detail: error.message };
    if (error.status === 409) return { errorCode: 'LOOP', detail: error.message };
    if (error.status === 403) return { errorCode: 'NOT_ALLOWED' };
  }
  return { errorCode: 'FAILED' };
}

/** One action for the automation screen. `intent`: create | enable | pause | archive | cancel. Lifecycle changes need confirm=yes. The API validates every definition and refuses loops. */
export async function automationAction(_prev: AutomationState, formData: FormData): Promise<AutomationState> {
  const business = await getActiveBusiness();
  if (!business) return { errorCode: 'NO_BUSINESS' };
  const intent = String(formData.get('intent') ?? '');
  const id = String(formData.get('id') ?? '');
  const opts = { businessId: business.id };
  try {
    if (intent === 'create') {
      let definition: unknown;
      try { definition = JSON.parse(String(formData.get('definition') ?? '')); } catch { return { errorCode: 'INVALID' }; }
      const name = String(formData.get('name') ?? '').trim();
      await apiFetch(`${BASE}/workflows`, { ...opts, method: 'POST', body: JSON.stringify({ name, definition }) });
      revalidatePath(PATH);
      return { done: 'created' };
    }
    if (intent === 'enable' || intent === 'pause' || intent === 'archive' || intent === 'cancel') {
      if (formData.get('confirm') !== 'yes') return { errorCode: 'CONFIRM_REQUIRED' };
      if (!UUID.test(id)) return { errorCode: 'FAILED' };
      const path = intent === 'cancel' ? `${BASE}/runs/${id}/cancel` : `${BASE}/workflows/${id}/${intent}`;
      await apiFetch(path, { ...opts, method: 'POST', body: JSON.stringify({ confirm: true }) });
      revalidatePath(PATH);
      return { done: intent };
    }
    return { errorCode: 'FAILED' };
  } catch (error) {
    return fail(error);
  }
}
