'use server';

import { revalidatePath } from 'next/cache';
import { apiFetch, ApiError } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { canUsePlatform, moderationPath } from '../moderation';

export interface AccessState { error?: string; notice?: string }
const SCOPES = ['author', 'publish_direct', 'manage_official', 'view_audit'] as const;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Every change is decided by the API (verified owner only); this action only relays the form and reports exactly what the API answered. */
export async function accessAction(_previous: AccessState, form: FormData): Promise<AccessState> {
  const operation = String(form.get('operation') ?? '');
  try {
    if (!canUsePlatform(await getCurrentUser())) return { error: 'Platform access is required.' };
    if (operation === 'grant') {
      const scopes = SCOPES.filter((s) => form.get(`scope_${s}`) === 'on');
      const expires = String(form.get('expiresAt') ?? '').trim();
      if (scopes.length === 0) return { error: 'Choose at least one scope.' };
      const expiresAt = expires ? new Date(`${expires}T23:59:59.000Z`) : null;
      if (expiresAt && Number.isNaN(expiresAt.getTime())) return { error: 'Enter a valid expiry date.' };
      await apiFetch(`${moderationPath}/access/delegations`, { method: 'POST', body: JSON.stringify({ email: String(form.get('email') ?? '').trim(), scopes, expiresAt: expiresAt ? expiresAt.toISOString() : null }) });
      revalidatePath(`${moderationPath}/access`);
      return { notice: 'Authority granted.' };
    }
    const id = String(form.get('id') ?? '');
    if (!uuid.test(id) || !['suspend', 'resume', 'revoke'].includes(operation)) return { error: 'Choose a supported action.' };
    if (operation === 'revoke' && form.get('confirm') !== 'on') return { error: 'Confirm that revocation is final.' };
    await apiFetch(`${moderationPath}/access/delegations/${id}/${operation}`, { method: 'POST', body: JSON.stringify({ reasonCode: operation === 'resume' ? null : `owner_${operation}` }) });
    revalidatePath(`${moderationPath}/access`);
    return { notice: { suspend: 'Authority suspended. It takes effect on the next request.', resume: 'Authority resumed.', revoke: 'Authority revoked. It cannot be reinstated; grant a new one if needed.' }[operation]! };
  } catch (error) {
    rethrowControlFlow(error);
    if (error instanceof ApiError) {
      if (error.status === 403) return { error: 'Only the verified platform owner can change official publishing authority.' };
      if (error.status === 404) return { error: 'No platform staff account has that e-mail address.' };
      if (error.status === 409) return { error: 'That account already has a delegation, or this one is final. Refresh and review the list.' };
      if (error.status === 422 || error.status === 400) return { error: 'The request was not accepted. Check the e-mail address, scopes and expiry.' };
    }
    return { error: 'The change could not be confirmed. Refresh the list before retrying.' };
  }
}
