'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import type { BusinessDto } from '@echo-grid-feedback/shared-types';
import { getTranslations } from 'next-intl/server';
import { apiFetch, ApiError } from '@/lib/api-client';
import { onboardingErrorKey } from '@/lib/onboarding-errors';
import { getActiveBusiness, getBusinesses } from '@/lib/business';
import { cookies } from 'next/headers';
import { ACTIVE_BUSINESS_COOKIE } from '@/lib/cookies';

export interface CreateBusinessState {
  error?: string;
}

interface CreateBusinessResult {
  businessId: string;
  ownerRoleId: string;
}

export async function createBusinessAction(
  _prevState: CreateBusinessState,
  formData: FormData,
): Promise<CreateBusinessState> {
  const name = String(formData.get('name') ?? '');
  // LEGAL-CENTER-01G: the Business Services Agreement version the owner saw (present only when the step was shown). The server re-validates it.
  const agreementVersionId = String(formData.get('agreementVersionId') ?? '');
  const agreementLocale = String(formData.get('agreementLocale') ?? 'en');
  const agreement = agreementVersionId ? { versionId: agreementVersionId, locale: agreementLocale } : undefined;

  try {
    // No slug is sent: the server generates the URL name and handles duplicates and retries (ONBOARDING-UX-01).
    await apiFetch<CreateBusinessResult>('/businesses', {
      method: 'POST',
      body: JSON.stringify({ name, ...(agreement ? { agreement } : {}) }),
    });
  } catch (err) {
    if (err instanceof ApiError && (err.code === 'BUSINESS_AGREEMENT_REQUIRED' || err.code === 'BUSINESS_AGREEMENT_STALE')) {
      const legalT = await getTranslations('legal.businessAgreement');
      if (err.code === 'BUSINESS_AGREEMENT_STALE') revalidatePath('/dashboard'); // re-render the form with the current agreement version
      return { error: legalT(err.code === 'BUSINESS_AGREEMENT_STALE' ? 'stale' : 'required') };
    }
    const t = await getTranslations('dashboard.createBusiness.errors');
    return { error: t(onboardingErrorKey(err)) };
  }

  // Without this, /dashboard renders from Next's cached Server Component
  // output, which doesn't yet reflect the business just created -- redirect
  // would land on a stale dashboard missing the new business entirely.
  revalidatePath('/dashboard');
  // The first screen after registration is the dashboard. The loyalty programme set-up is offered when the owner taps Loyalty (and as an unfinished
  // task on the overview); the business earns nothing until a programme is active, so skipping it never applies an earning policy silently.
  redirect('/dashboard');
}

// ---- Settings (i18n & Multi-Currency Block 3) ------------------------------

export interface BusinessSettingsFormState {
  error?: string;
  success?: boolean;
}

const SETTINGS_PATH = '/dashboard/settings';

/**
 * The only mutation path for a business's name/defaultLocale/
 * defaultCurrency/defaultTimezone -- backs the settings form added in
 * Block 3. 403s surface via the same state.error + form-error UI every
 * other gated form in this app uses (business:manage_settings is not
 * checked client-side, matching this codebase's one deliberate,
 * consistent permission-UX convention -- see notification-log.tsx's
 * comment for the same rationale applied elsewhere).
 */
export async function updateBusinessSettingsAction(
  _prevState: BusinessSettingsFormState,
  formData: FormData,
): Promise<BusinessSettingsFormState> {
  const business = await getActiveBusiness();
  if (!business) return { error: 'No active business.' };

  try {
    await apiFetch<BusinessDto>('/businesses/me', {
      method: 'PATCH',
      businessId: business.id,
      body: JSON.stringify({
        name: String(formData.get('name') ?? ''),
        categoryKey: String(formData.get('categoryKey') ?? '').trim() || undefined,
        defaultLocale: formData.has('defaultLocale') ? String(formData.get('defaultLocale')) : undefined,
        defaultCurrency: String(formData.get('defaultCurrency') ?? ''),
        defaultTimezone: String(formData.get('defaultTimezone') ?? ''),
      }),
    });
  } catch (err) {
    if (err instanceof ApiError) return { error: err.message };
    return { error: 'Something went wrong. Please try again.' };
  }

  revalidatePath(SETTINGS_PATH);
  revalidatePath('/dashboard/profile');
  revalidatePath('/dashboard/profile/public');
  revalidatePath('/dashboard/publishing');
  return { success: true };
}

/** Validates the selection against the authenticated membership list before
 * persisting it, so a forged form value can never establish tenant access. */
export async function switchBusinessAction(formData: FormData): Promise<void> {
  const businessId = String(formData.get('businessId') ?? '');
  const businesses = await getBusinesses();
  if (!businesses.some((business) => business.id === businessId)) return;

  (await cookies()).set(ACTIVE_BUSINESS_COOKIE, businessId, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 365 * 24 * 60 * 60,
  });
  revalidatePath('/dashboard', 'layout');
  redirect('/dashboard');
}

