import { getCurrencyOptions } from '@/lib/currencies';
import { redirect } from 'next/navigation';
import type { BusinessCategoryDto, CurrentUserDto } from '@echo-grid-feedback/shared-types';
import { getLocale, getTranslations } from 'next-intl/server';
import { getActiveBusiness } from '@/lib/business';
import Link from 'next/link';
import { apiFetch } from '@/lib/api-client';
import { getMyAccess } from '@/lib/permissions';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';
import { SettingsForm } from './settings-form';
import { ChangePasswordForm } from './change-password-form';
import { ProfileForm } from './profile-form';
import { loadBusinessLinkStatus } from '@/lib/identity-link-status';
import { LinkedAccountsCard } from '@/components/account/linked-accounts-card';

/**
 * Business settings -- name and locale/currency/timezone defaults (i18n &
 * Multi-Currency Block 3, translated in Block 4 as part of the same pass
 * that translated this page's own nav entry). Top-level nav entry, not
 * nested under any existing module: these fields are business-wide, not
 * owned by Branches/Loyalty/Analytics. See lib/actions/business.ts's
 * updateBusinessSettingsAction for the write path and its permission note.
 */
export default async function BusinessSettingsPage() {
  const [business, user, access, linkStatus] = await Promise.all([
    getActiveBusiness(),
    apiFetch<CurrentUserDto>('/auth/me'),
    getMyAccess(),
    loadBusinessLinkStatus(),
  ]);
  if (!business) redirect('/dashboard');
  const categories = access.permissions.has('business:manage_settings')
    ? await apiFetch<BusinessCategoryDto[]>('/business-categories').catch(() => undefined)
    : undefined;

  const t = await getTranslations('dashboard.settings');
  const nav = await getTranslations('dashboard.nav');
  const profile = await getTranslations('dashboard.profile');

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold text-neutral-900">{t('title')}</h1>
        <p data-business-eyebrow="" className="text-sm text-neutral-500">{business.name}</p>
      </div>

      <nav aria-label={t('title')} className="flex flex-wrap gap-2 rounded-xl border border-neutral-200 p-3">
        <a href="#business-settings" className="rounded-lg px-3 py-2 text-sm font-medium underline underline-offset-4">{profile('businessTitle')}</a>
        <a href="#account-settings" className="rounded-lg px-3 py-2 text-sm font-medium underline underline-offset-4">{profile('accountTitle')}</a>
        {access.known && access.permissions.has('team:view') && <Link href="/dashboard/settings/team" className="rounded-lg px-3 py-2 text-sm font-medium underline underline-offset-4">{nav('team')}</Link>}
        {access.known && access.permissions.has('billing:view') && <Link href="/dashboard/billing" className="rounded-lg px-3 py-2 text-sm font-medium underline underline-offset-4">{nav('billing')}</Link>}
      </nav>

      <section id="business-settings" aria-labelledby="business-settings-heading" className="flex scroll-mt-4 flex-col gap-3">
        <h2 id="business-settings-heading" className="text-lg font-semibold">{profile('businessTitle')}</h2>
      <Card>
        <CardHeader>
          <CardTitle>{t('generalTitle')}</CardTitle>
          <CardDescription>{t('generalDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          <SettingsForm business={business} currencies={getCurrencyOptions(await getLocale(), business.defaultCurrency)} {...(categories === undefined ? {} : { categories })} />
        </CardContent>
      </Card>
      </section>

      <section id="account-settings" aria-labelledby="account-settings-heading" className="flex scroll-mt-4 flex-col gap-3">
        <h2 id="account-settings-heading" className="text-lg font-semibold">{profile('accountTitle')}</h2>
      <Card>
        <CardHeader>
          <CardTitle>{t('profileTitle')}</CardTitle>
          <CardDescription>{t('profileDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          <ProfileForm user={user} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{t('securityTitle')}</CardTitle>
          <CardDescription>{t('securityDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          <ChangePasswordForm />
        </CardContent>
      </Card>
        {linkStatus ? <LinkedAccountsCard side="business" status={linkStatus} /> : null}
      </section>

      {access.known && access.permissions.has('business:delete') && (
        <Card>
          <CardHeader>
            <CardTitle>{t('closureTitle')}</CardTitle>
            <CardDescription>{t('closureDescription')}</CardDescription>
          </CardHeader>
          <CardContent>
            <Link href="/dashboard/settings/closure" className="text-sm underline">{t('closureLink')}</Link>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
