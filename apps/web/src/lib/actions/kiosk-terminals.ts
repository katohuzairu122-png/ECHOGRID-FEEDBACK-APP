'use server';

import { revalidatePath } from 'next/cache';
import { ApiError } from '@/lib/api-error';
import { apiFetch } from '@/lib/api-client';
import { getActiveBusiness } from '@/lib/business';

export interface KioskTerminalState {
  /** A stable code the screen translates; never raw server text. */
  errorCode?: 'NO_BUSINESS' | 'UNAVAILABLE' | 'INVALID' | 'NOT_ALLOWED' | 'CONFIRM_REQUIRED' | 'FAILED';
  registered?: boolean;
  /** The one-time credential, present only in the registration response. It is held in memory by the screen and never persisted or logged. */
  credential?: string;
  revoked?: number;
}

const BASE = '/kiosk-terminals';
const PATH = '/dashboard/loyalty/kiosks';

function fail(error: unknown): KioskTerminalState {
  if (error instanceof ApiError) {
    if (error.status === 404) return { errorCode: 'UNAVAILABLE' };
    if (error.status === 422 || error.status === 400) return { errorCode: 'INVALID' };
    if (error.status === 403 || error.status === 409) return { errorCode: 'NOT_ALLOWED' };
  }
  return { errorCode: 'FAILED' };
}

/** One action for the terminals screen. `intent`: register | revoke | revokeAll. Revoking needs confirm=yes. */
export async function kioskTerminalAction(_prev: KioskTerminalState, formData: FormData): Promise<KioskTerminalState> {
  const business = await getActiveBusiness();
  if (!business) return { errorCode: 'NO_BUSINESS' };
  const intent = String(formData.get('intent') ?? '');
  const opts = { businessId: business.id, method: 'POST' as const };
  try {
    if (intent === 'register') {
      const label = String(formData.get('label') ?? '').trim();
      const branchId = String(formData.get('branchId') ?? '');
      if (!label || !branchId) return { errorCode: 'INVALID' };
      const res = await apiFetch<{ credential: string }>(BASE, { ...opts, body: JSON.stringify({ label, branchId }) });
      revalidatePath(PATH);
      return { registered: true, credential: res.credential };
    }
    if (intent === 'revoke' || intent === 'revokeAll') {
      if (formData.get('confirm') !== 'yes') return { errorCode: 'CONFIRM_REQUIRED' };
      if (intent === 'revoke') {
        await apiFetch(`${BASE}/${encodeURIComponent(String(formData.get('terminalId') ?? ''))}/revoke`, { ...opts, body: JSON.stringify({ confirm: true }) });
        revalidatePath(PATH);
        return { revoked: 1 };
      }
      const res = await apiFetch<{ revoked: number }>(`${BASE}/revoke-all`, { ...opts, body: JSON.stringify({ confirm: true }) });
      revalidatePath(PATH);
      return { revoked: res.revoked };
    }
    return { errorCode: 'FAILED' };
  } catch (error) {
    return fail(error);
  }
}
