import { notFound } from 'next/navigation';
import { SignupRequestForm } from './signup-request-form';
import { safeCustomerAuthPath } from '@/lib/safe-redirect';
import { isCustomerEmailAuthWebEnabled } from '@/lib/customer-email-auth-client';
import { getCustomerPasswordMinLength } from '@/lib/customer-password-policy';
import { loadAcceptanceRequirements, legalLocale } from '@/lib/legal/legal-acceptance-api';

/** GCLAP-01: registration creates the persistent QR and lands on it; an explicit safe return path still wins. */
const REGISTRATION_LANDING = '/loyalty/dashboard/qr';

export const dynamic = 'force-dynamic';

export default async function CustomerSignupPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (!isCustomerEmailAuthWebEnabled()) notFound();
  const { next } = await searchParams;
  // LEGAL-CENTER-01D: null (gate off, nothing published, or any failure) keeps the form exactly as it was.
  const [acceptance, locale] = await Promise.all([loadAcceptanceRequirements(), legalLocale()]);
  return <SignupRequestForm next={next ? safeCustomerAuthPath(next) : REGISTRATION_LANDING} minLength={getCustomerPasswordMinLength() ?? undefined} acceptance={acceptance} legalLocale={locale} />;
}
