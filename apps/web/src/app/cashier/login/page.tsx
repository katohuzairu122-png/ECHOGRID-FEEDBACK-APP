import { redirect } from 'next/navigation';
import { getCashierAccessToken, getCashierRefreshToken } from '@/lib/cashier/session';
import { canPromoteCashierInstall } from '@/lib/cashier/host';
import { CashierLoginForm } from './cashier-login-form';
import { Logo } from '@/components/brand';
import { canOfferCashierLanguage } from '@/lib/cashier/language-handoff-server';
import { CashierLanguageOffer } from '@/components/cashier/cashier-language-offer';
import { PreviewLanguageSelector } from '@/components/preview-language-selector';
import { ThemeToggle } from '@/components/theme/theme-toggle';

/**
 * `reason` is set by the refresh handler when it could not restore a session: the form is then shown unconditionally,
 * so a refusal can never bounce between the sign-in and the app. Otherwise a device that already has a session goes
 * straight to the counter (the layout re-validates it) and a lapsed access token is renewed by the refresh handler.
 */
export default async function CashierLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string }>;
}) {
  const { reason } = await searchParams;
  if (!reason) {
    if (await getCashierAccessToken()) redirect('/cashier');
    if (await getCashierRefreshToken()) redirect('/cashier/session/refresh');
  }
  return (
    <>
      <div className="flex items-center justify-between gap-3 px-3 pt-2">
        <Logo iconSize={28} />
        <div className="flex items-center gap-2">
          <PreviewLanguageSelector toolbar />
          <ThemeToggle />
        </div>
      </div>
      {(await canOfferCashierLanguage()) && <CashierLanguageOffer />}
      <CashierLoginForm showInstall={canPromoteCashierInstall()} />
    </>
  );
}
