import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Button } from '@/components/ui';
import { hasCustomerSession } from '@/lib/customer-session';
import { customerLogoutAction } from '@/lib/actions/customer-auth';
import { isLegalAcceptanceWebEnabled, legalLocale, loadCustomerAcceptanceStatus } from '@/lib/legal/legal-acceptance-api';
import { AcceptTermsForm } from './accept-form';

export const dynamic = 'force-dynamic';

/** LEGAL-CENTER-01D: re-acceptance after the Terms were first published or a newer version was published. Inert unless the gate is on. */
export default async function AcceptTermsPage() {
  if (!isLegalAcceptanceWebEnabled()) redirect('/loyalty/dashboard');
  if (!(await hasCustomerSession())) redirect('/loyalty/login?next=%2Floyalty%2Faccept-terms');
  const status = await loadCustomerAcceptanceStatus('/loyalty/accept-terms');
  const terms = status?.items.find((i) => i.purpose === 'terms_acceptance')?.version;
  const privacy = status?.items.find((i) => i.purpose === 'privacy_notice_presented')?.version;
  if (!status?.required || !terms || !privacy) redirect('/loyalty/dashboard');
  const [t, locale] = await Promise.all([getTranslations('legal.acceptance.reaccept'), legalLocale()]);
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-xl flex-col justify-center gap-5 p-6">
      <h1 className="text-2xl font-semibold">{t('title')}</h1>
      <p className="text-sm text-neutral-700">{t('intro')}</p>
      <AcceptTermsForm requirements={{ active: true, terms, privacy }} locale={locale} />
      <form action={customerLogoutAction}>
        <Button variant="outline" type="submit">{t('signOut')}</Button>
      </form>
    </main>
  );
}
