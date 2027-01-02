import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Logo } from '@/components/brand';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';
import { apiFetch } from '@/lib/api-client';
import { loadGlobalProfile } from '@/lib/global-profile-server';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { BUSINESS_HOME, CUSTOMER_HOME, chooserDestinations } from '@/lib/auth/post-sign-in-route';

export const dynamic = 'force-dynamic';

/** True only when the staff session is verified by the API right now (a cookie being present is not proof). */
async function businessSessionVerified(): Promise<boolean> {
  try {
    await apiFetch('/auth/me');
    return true;
  } catch (error) {
    rethrowControlFlow(error);
    return false;
  }
}

/**
 * CX-29: shown only to a person who has just verified BOTH a customer and a business credential. Each option is plain
 * navigation into a workspace whose own session already exists: nothing here creates, merges or transfers a session or a
 * privilege. If either session cannot be confirmed now the page fails closed: it opens the one verified workspace, or the
 * sign-in page when neither is.
 */
export default async function AccountChooserPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const [customerProfile, businessOk] = await Promise.all([loadGlobalProfile(), businessSessionVerified()]);
  const customerOk = customerProfile !== null;
  if (!customerOk && !businessOk) redirect('/login');
  const destinations = chooserDestinations(next);
  if (!businessOk) redirect(destinations.customer || CUSTOMER_HOME);
  if (!customerOk) redirect(destinations.business || BUSINESS_HOME);

  const t = await getTranslations('auth.accountChooser');
  const option = 'flex min-h-16 flex-col justify-center rounded-lg border border-neutral-200 bg-white px-5 py-3 text-start hover:border-brand-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600';
  return (
    <main data-ws-root="" className="flex min-h-screen flex-col items-center justify-center gap-6 bg-neutral-50 px-4 py-8">
      <Logo variant="full" iconSize={40} />
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>{t('title')}</CardTitle>
          <CardDescription>{t('description')}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <Link href={destinations.customer} className={option}>
            <span className="font-semibold text-neutral-900">{t('customer')}</span>
            <span className="text-sm text-neutral-600">{t('customerHint')}</span>
          </Link>
          <Link href={destinations.business} className={option}>
            <span className="font-semibold text-neutral-900">{t('business')}</span>
            <span className="text-sm text-neutral-600">{t('businessHint')}</span>
          </Link>
        </CardContent>
      </Card>
    </main>
  );
}
