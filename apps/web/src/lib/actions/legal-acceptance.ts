'use server';

import { redirect } from 'next/navigation';
import { customerApiFetch } from '@/lib/customer-api-client';
import { ApiError } from '@/lib/api-error';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';

export type LegalAcceptanceActionState = { error?: 'required' | 'stale' | 'unavailable' };
const text = (formData: FormData, key: string) => String(formData.get(key) ?? '').trim();

/** Re-acceptance by a signed-in customer. The API records the versions only if they are the current published ones. */
export async function acceptLegalAction(_previous: LegalAcceptanceActionState, formData: FormData): Promise<LegalAcceptanceActionState> {
  if (formData.get('acceptTerms') !== 'on') return { error: 'required' };
  const termsVersionId = text(formData, 'termsVersionId');
  const privacyVersionId = text(formData, 'privacyVersionId');
  if (!termsVersionId || !privacyVersionId) return { error: 'stale' };
  const locale = text(formData, 'legalLocale');
  try {
    await customerApiFetch('/consents/legal-acceptance', {
      method: 'POST',
      body: JSON.stringify({ termsVersionId, privacyVersionId, marketing: formData.get('marketingOptIn') === 'on', ...(locale ? { locale } : {}) }),
    }, '/loyalty/accept-terms');
  } catch (error) {
    rethrowControlFlow(error);
    if (error instanceof ApiError && error.status === 409) return { error: 'stale' };
    if (error instanceof ApiError && error.status === 422) return { error: 'required' };
    return { error: 'unavailable' };
  }
  redirect('/loyalty/dashboard');
}
