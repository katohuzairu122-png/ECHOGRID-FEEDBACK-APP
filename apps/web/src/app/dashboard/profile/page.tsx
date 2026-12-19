import { getCurrencyOptions } from '@/lib/currencies';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import type { BusinessCategoryDto, CurrentUserDto } from '@echo-grid-feedback/shared-types';
import { LOCALE_LABELS } from '@echo-grid-feedback/shared-types';
import { getLocale, getTranslations } from 'next-intl/server';
import { getActiveBusiness } from '@/lib/business';
import { apiFetch } from '@/lib/api-client';
import { getMyAccess } from '@/lib/permissions';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';
import { SettingsForm } from '../settings/settings-form';
import { ProfileForm } from '../settings/profile-form';

/**
 * NAV-D01: the dedicated Business Profile. It reuses the existing business record, the existing user profile form
 * and the existing settings write path (updateBusinessSettingsAction, which the API authorizes with
 * business:manage_settings). Without that permission the business details are shown read-only.
 */
export default async function BusinessProfilePage() {
  const [business, user, access] = await Promise.all([
    getActiveBusiness(),
    apiFetch<CurrentUserDto>('/auth/me'),
    getMyAccess(),
  ]);
  if (!business) redirect('/dashboard');
  const categories = access.permissions.has('business:manage_settings')
    ? await apiFetch<BusinessCategoryDto[]>('/business-categories').catch(() => undefined)
    : undefined;
  const t = await getTranslations('dashboard.profile');
  const canEdit = access.permissions.has('business:manage_settings');

  return (
    <div className="flex flex-col gap-6">
      <header className="rounded-2xl border border-neutral-200 bg-white p-5 sm:p-6">
        <p className="text-xs font-medium text-neutral-500">{t('title')}</p>
        <div className="mt-3 flex items-center gap-4">
          <span aria-hidden="true" className="grid size-12 shrink-0 place-items-center rounded-xl bg-brand-50 text-lg font-semibold text-brand-700">{Array.from(business.name.trim())[0]?.toLocaleUpperCase() ?? '—'}</span>
          <div className="min-w-0">
            <h1 className="break-words text-2xl font-semibold text-neutral-900">{business.name}</h1>
            <p className="text-sm text-neutral-500">{t('subtitle')}</p>
          </div>
        </div>
        <dl className="mt-5 grid grid-cols-1 gap-3 border-t border-neutral-200 pt-4 text-sm sm:grid-cols-3">
          <div><dt className="text-neutral-500">{t('language')}</dt><dd>{LOCALE_LABELS[business.defaultLocale]}</dd></div>
          <div><dt className="text-neutral-500">{t('currency')}</dt><dd>{business.defaultCurrency}</dd></div>
          <div><dt className="text-neutral-500">{t('timezone')}</dt><dd>{business.defaultTimezone}</dd></div>
        </dl>
      </header>

      <Card>
        <CardHeader>
          <CardTitle>{t('businessTitle')}</CardTitle>
          <CardDescription>{t('businessDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          {canEdit ? (
            <SettingsForm business={business} currencies={getCurrencyOptions(await getLocale(), business.defaultCurrency)} {...(categories === undefined ? {} : { categories })} />
          ) : (
            <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
              <div><dt className="text-neutral-500">{t('name')}</dt><dd>{business.name}</dd></div>
              <div><dt className="text-neutral-500">{t('language')}</dt><dd>{LOCALE_LABELS[business.defaultLocale]}</dd></div>
              <div><dt className="text-neutral-500">{t('currency')}</dt><dd>{business.defaultCurrency}</dd></div>
              <div><dt className="text-neutral-500">{t('timezone')}</dt><dd>{business.defaultTimezone}</dd></div>
            </dl>
          )}
        </CardContent>
      </Card>

      {access.permissions.has('profile:edit') ? (
        <Card>
          <CardHeader>
            <CardTitle>{t('publicListingTitle')}</CardTitle>
            <CardDescription>{t('publicListingDescription')}</CardDescription>
          </CardHeader>
          <CardContent>
            <Link href="/dashboard/profile/public" className="text-sm font-medium underline underline-offset-4">
              {t('publicListingLink')}
            </Link>
          </CardContent>
        </Card>
      ) : null}

      {access.permissions.has('profile:submit') ? (
        <Card>
          <CardHeader>
            <CardTitle>{t('verificationTitle')}</CardTitle>
            <CardDescription>{t('verificationDescription')}</CardDescription>
          </CardHeader>
          <CardContent>
            <Link href="/dashboard/profile/verification" className="text-sm font-medium underline underline-offset-4">
              {t('verificationLink')}
            </Link>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t('accountTitle')}</CardTitle>
          <CardDescription>{t('accountDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          <ProfileForm user={user} />
        </CardContent>
      </Card>

      <p className="text-sm">
        <Link href="/dashboard/settings" className="underline underline-offset-4">
          {t('moreSettings')}
        </Link>
      </p>
    </div>
  );
}
