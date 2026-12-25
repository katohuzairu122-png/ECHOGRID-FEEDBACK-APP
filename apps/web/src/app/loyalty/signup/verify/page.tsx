import { notFound } from 'next/navigation';
import { SignupVerifyForm } from './signup-verify-form';
import { safeCustomerAuthPath } from '@/lib/safe-redirect';
import { isCustomerEmailAuthWebEnabled } from '@/lib/customer-email-auth-client';
import { getCustomerPasswordMinLength } from '@/lib/customer-password-policy';

/** GCLAP-01: registration creates the persistent QR and lands on it; an explicit safe return path still wins. */
const REGISTRATION_LANDING = '/loyalty/dashboard/qr';

export const dynamic = 'force-dynamic';

// The proof lives only in the URL fragment, which the server never receives; the client component reads it.
export default async function CustomerSignupVerifyPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (!isCustomerEmailAuthWebEnabled()) notFound();
  const { next } = await searchParams;
  return <SignupVerifyForm next={next ? safeCustomerAuthPath(next) : REGISTRATION_LANDING} minLength={getCustomerPasswordMinLength() ?? undefined} />;
}
