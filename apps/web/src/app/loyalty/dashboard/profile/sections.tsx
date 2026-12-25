import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { isPrivacyCenterWebEnabled } from '@/lib/privacy-center';
import { loadPrivacyCenter } from '@/lib/privacy-center-api';
import { PrivacyCenterUnavailable, PrivacyCenterView } from '@/components/privacy-center/privacy-center-view';
import { customerApiFetch } from '@/lib/customer-api-client';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import type { CustomerNotificationCategoriesDto } from '@echo-grid-feedback/shared-types';
import { NotificationCategoriesForm } from '@/components/account/notification-categories-form';
import type { CustomerProfileDto } from '@/lib/customer-profile';
import { LanguageSelector } from '@/components/language-selector';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';
import { getCompatibleCustomerCredentials } from '@/lib/customer-session';
import { CustomerProfileForm } from '../settings/profile-form';
import { CustomerSecurityForm } from '../settings/security-form';
import { CustomerEmailUpgradeForm } from '../settings/email-upgrade-form';
import {
  isCustomerEmailAuthWebEnabled,
  isCustomerRecoveryWebEnabled,
} from '@/lib/customer-email-auth-client';
import { CustomerRecoveryCodesForm } from '../settings/recovery-codes-form';
import { CustomerDeletionRequestForm } from '../settings/deletion-request-form';


/**
 * PROF-03: each former anchor block of "My profile" is its own page under /loyalty/dashboard/profile/<tab>. Every section loads only
 * what it needs (the account record where it shows verification state, translations, feature flags) and keeps the exact forms,
 * flags and rules it had as one long page; nothing here changes what the API is asked or what a customer may do.
 */

export async function AccountInformationSection() {
  const [account, settingsT] = await Promise.all([
    customerApiFetch<CustomerProfileDto>('/loyalty/me/profile'),
    getTranslations('loyalty.customer.settings'),
  ]);
  return (
    <section aria-labelledby="account-information-title" className="flex flex-col gap-3">
      <div>
        <h2 id="account-information-title" className="text-xl font-semibold">{settingsT('title')}</h2>
        <p className="mt-1 text-sm text-neutral-600">{settingsT('description')}</p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>{settingsT('profileTitle')}</CardTitle>
          <CardDescription>{settingsT('profileDescription')}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <CustomerProfileForm name={account.name ?? ''} />
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="font-medium text-neutral-700">{settingsT('emailLabel')}</dt>
              <dd className="text-neutral-900">{account.email ?? settingsT('notSet')}</dd>
            </div>
            <div>
              <dt className="font-medium text-neutral-700">{settingsT('emailStatusLabel')}</dt>
              <dd className="text-neutral-900">
                {account.emailVerified ? settingsT('verified') : settingsT('unverified')}
              </dd>
            </div>
            <div>
              <dt className="font-medium text-neutral-700">{settingsT('phoneLabel')}</dt>
              <dd className="text-neutral-900">{account.phoneMasked ?? settingsT('notSet')}</dd>
            </div>
            <div>
              <dt className="font-medium text-neutral-700">{settingsT('phoneStatusLabel')}</dt>
              <dd className="text-neutral-900">
                {account.phoneVerified ? settingsT('verified') : settingsT('unverified')}
              </dd>
            </div>
          </dl>
          <div className="flex flex-col items-start gap-2">
            <Link
              className="text-sm font-medium text-brand-700 underline"
              href="/loyalty/dashboard/phone"
            >
              {settingsT('phoneAction')}
            </Link>
            <p className="text-xs text-neutral-600">{settingsT('phoneChangeNote')}</p>
          </div>
        </CardContent>
      </Card>
    </section>
  );
}

export async function SecuritySection() {
  const [account, settingsT, profileT, recoveryT, credentials] = await Promise.all([
    customerApiFetch<CustomerProfileDto>('/loyalty/me/profile'),
    getTranslations('loyalty.customer.settings'),
    getTranslations('loyalty.customer.profile'),
    getTranslations('loyalty.customer.accountRecovery'),
    getCompatibleCustomerCredentials(),
  ]);
  return (
    <section aria-labelledby="password-security-title" className="flex flex-col gap-4">
      <h2 id="password-security-title" className="text-xl font-semibold">{profileT('passwordSecurity')}</h2>
      {account.emailVerified &&
        credentials.kind === 'rotating' &&
        isCustomerRecoveryWebEnabled() && (
          <Card className="mb-4">
            <CardHeader>
              <CardTitle>{recoveryT('recoveryCodesTitle')}</CardTitle>
              <CardDescription>{recoveryT('recoveryCodesDescription')}</CardDescription>
            </CardHeader>
            <CardContent>
              <CustomerRecoveryCodesForm />
            </CardContent>
          </Card>
        )}
      <Card>
        <CardHeader>
          <CardTitle>{settingsT('securityTitle')}</CardTitle>
          <CardDescription>{settingsT('securityDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          {account.emailVerified ? (
            <CustomerSecurityForm canManageSessions={credentials.kind === 'rotating'} />
          ) : isCustomerEmailAuthWebEnabled() &&
            process.env.CUSTOMER_LEGACY_UPGRADE_ENABLED === 'true' ? (
            <CustomerEmailUpgradeForm canUpgrade={credentials.kind === 'rotating'} />
          ) : (
            <p className="text-sm text-neutral-600">{settingsT('passwordNotAvailable')}</p>
          )}
        </CardContent>
      </Card>
    </section>
  );
}

export async function PrivacySection() {
  // LEGAL-CENTER-01H: when enabled, this tab is the Privacy and Consent Preferences page; otherwise it is exactly what it was.
  if (isPrivacyCenterWebEnabled()) {
    const [data, locale] = await Promise.all([loadPrivacyCenter(), getLocale()]);
    return data ? <PrivacyCenterView data={data} translated={locale !== 'en'} /> : <PrivacyCenterUnavailable />;
  }
  const profileT = await getTranslations('loyalty.customer.profile');
  return (
    <section aria-labelledby="privacy-permissions-title" className="flex flex-col gap-3">
      <h2 id="privacy-permissions-title" className="text-xl font-semibold">{profileT('privacyPermissions')}</h2>
      <Card>
        <CardHeader>
          <CardDescription>{profileT('privacyControlsDescription')}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-4">
          <a
            className="text-sm font-medium text-brand-700 underline"
            href="/loyalty/dashboard/loyalties"
          >
            {profileT('manageLoyalties')}
          </a>
          <Link
            className="text-sm font-medium text-brand-700 underline"
            href="/loyalty/dashboard/community"
          >
            {profileT('manageCommunity')}
          </Link>
        </CardContent>
      </Card>
    </section>
  );
}

/** GCLAP-01E (roadmap page 06): the customer's global notification categories inside the existing Account settings. Per-business choices stay on each business page. */
export async function NotificationsSection() {
  const [profileT, t, categories] = await Promise.all([
    getTranslations('loyalty.customer.profile'),
    getTranslations('loyalty.customer.notificationCategories'),
    customerApiFetch<CustomerNotificationCategoriesDto>('/loyalty/me/notification-categories').catch((error: unknown) => {
      rethrowControlFlow(error);
      return null;
    }),
  ]);
  return (
    <section aria-labelledby="notification-preferences-title" className="flex flex-col gap-3">
      <div>
        <h2 id="notification-preferences-title" className="text-xl font-semibold">{profileT('notifications')}</h2>
        <p className="mt-1 text-sm text-neutral-600">{t('intro')}</p>
      </div>
      <Card>
        <CardContent className="flex flex-col gap-4 pt-6">
          {categories ? (
            <NotificationCategoriesForm value={categories} />
          ) : (
            <p role="status" data-testid="nc-unavailable" className="text-sm text-neutral-600">{t('unavailable')}</p>
          )}
          <Link className="text-sm font-medium text-brand-700 underline" href="/loyalty/dashboard/loyalties" data-testid="nc-manage-businesses">
            {t('manageBusinesses')}
          </Link>
        </CardContent>
      </Card>
    </section>
  );
}

export async function LanguageSection() {
  const profileT = await getTranslations('loyalty.customer.profile');
  return (
    <section aria-labelledby="language-region-title" className="flex flex-col gap-3">
      <h2 id="language-region-title" className="text-xl font-semibold">{profileT('languageRegion')}</h2>
      <Card>
        <CardContent className="pt-6">
          <p className="mb-2 text-sm text-neutral-600">{profileT('languageDescription')}</p>
          <LanguageSelector className="w-56" />
        </CardContent>
      </Card>
    </section>
  );
}

export async function HelpSection() {
  const profileT = await getTranslations('loyalty.customer.profile');
  return (
    <section aria-labelledby="help-support-title" className="flex flex-col gap-3">
      <h2 id="help-support-title" className="text-xl font-semibold">{profileT('helpSupport')}</h2>
      <Card>
        <CardContent className="pt-6">
          <Link className="text-sm font-medium text-brand-700 underline" href="/support">
            {profileT('openSupport')}
          </Link>
        </CardContent>
      </Card>
    </section>
  );
}

/** Account management (deletion request). The page itself 404s when the feature flag is off; the same eligibility rule applies as before. */
export async function ManageSection() {
  const [account, profileT, deletionT, credentials] = await Promise.all([
    customerApiFetch<CustomerProfileDto>('/loyalty/me/profile'),
    getTranslations('loyalty.customer.profile'),
    getTranslations('loyalty.customer.accountDeletion'),
    getCompatibleCustomerCredentials(),
  ]);
  const canDelete = account.emailVerified && credentials.kind === 'rotating';
  return (
    <section aria-labelledby="account-management-title" className="flex flex-col gap-3">
      <h2 id="account-management-title" className="text-xl font-semibold">{profileT('accountManagement')}</h2>
      {canDelete ? (
        <Card>
          <CardHeader>
            <CardTitle>{deletionT('title')}</CardTitle>
          </CardHeader>
          <CardContent>
            <CustomerDeletionRequestForm />
          </CardContent>
        </Card>
      ) : (
        <p className="text-sm text-neutral-600">{profileT('accountDeletionUnavailable')}</p>
      )}
    </section>
  );
}
