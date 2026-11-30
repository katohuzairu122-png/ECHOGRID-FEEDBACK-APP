import { notFound } from 'next/navigation';
import { SignupRequestForm } from './signup-request-form';
import { safeCustomerAuthPath } from '@/lib/safe-redirect';
import { isCustomerEmailAuthWebEnabled } from '@/lib/customer-email-auth-client';
import { getCustomerPasswordMinLength } from '@/lib/customer-password-policy';

export const dynamic = 'force-dynamic';

export default async function CustomerSignupPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (!isCustomerEmailAuthWebEnabled()) notFound();
  const { next } = await searchParams;
  return <SignupRequestForm next={safeCustomerAuthPath(next)} minLength={getCustomerPasswordMinLength() ?? undefined} />;
}
