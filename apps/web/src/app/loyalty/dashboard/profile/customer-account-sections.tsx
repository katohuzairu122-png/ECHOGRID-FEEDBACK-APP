import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { customerApiFetch } from '@/lib/customer-api-client';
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
import { isCustomerDeletionWebEnabled } from '@/lib/customer-deletion-config';

export async function CustomerAccountSections() {
  const [account, settingsT, profileT, recoveryT, credentials] = await Promise.all([
    customerApiFetch<CustomerProfileDto>('/loyalty/me/profile'),
    getTranslations('loyalty.customer.settings'),
    getTranslations('loyalty.customer.profile'),
    getTranslations('loyalty.customer.accountRecovery'),
    getCompatibleCustomerCredentials(),
  ]);
  const canDelete =
    isCustomerDeletionWebEnabled() && account.emailVerified && credentials.kind === 'rotating';

  return (
    <div className="flex w-full flex-col gap-6">
      <section id="account-information" className="scroll-mt-24">
        <h2 className="mb-3 text-xl font-semibold">{settingsT('title')}</h2>
        <p className="mb-4 text-sm text-neutral-600">{settingsT('description')}</p>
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

      <section id="password-security" className="scroll-mt-24">
        <h2 className="mb-3 text-xl font-semibold">{profileT('passwordSecurity')}</h2>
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

      <section id="privacy-permissions" className="scroll-mt-24">
        <h2 className="mb-3 text-xl font-semibold">{profileT('privacyPermissions')}</h2>
        <Card>
          <CardHeader>
            <CardDescription>{profileT('privacyControlsDescription')}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-4">
            <Link
              className="text-sm font-medium text-brand-700 underline"
              href="/loyalty/dashboard/loyalties"
            >
              {profileT('manageLoyalties')}
            </Link>
            <Link
              className="text-sm font-medium text-brand-700 underline"
              href="/loyalty/dashboard/community"
            >
              {profileT('manageCommunity')}
            </Link>
          </CardContent>
        </Card>
      </section>

      <section id="notification-preferences" className="scroll-mt-24">
        <h2 className="mb-3 text-xl font-semibold">{profileT('notifications')}</h2>
        <Card>
          <CardContent className="pt-6">
            <p className="mb-3 text-sm text-neutral-600">
              {profileT('notificationControlsDescription')}
            </p>
            <Link
              className="text-sm font-medium text-brand-700 underline"
              href="/loyalty/dashboard/loyalties"
            >
              {profileT('manageNotifications')}
            </Link>
          </CardContent>
        </Card>
      </section>

      <section id="language-region" className="scroll-mt-24">
        <h2 className="mb-3 text-xl font-semibold">{profileT('languageRegion')}</h2>
        <Card>
          <CardContent className="pt-6">
            <p className="mb-2 text-sm text-neutral-600">{profileT('languageDescription')}</p>
            <LanguageSelector className="w-56" />
          </CardContent>
        </Card>
      </section>

      <section id="help-support" className="scroll-mt-24">
        <h2 className="mb-3 text-xl font-semibold">{profileT('helpSupport')}</h2>
        <Card>
          <CardContent className="pt-6">
            <Link className="text-sm font-medium text-brand-700 underline" href="/support">
              {profileT('openSupport')}
            </Link>
          </CardContent>
        </Card>
      </section>

      {isCustomerDeletionWebEnabled() && (
        <section id="account-management" className="scroll-mt-24">
          <h2 className="mb-3 text-xl font-semibold">{profileT('accountManagement')}</h2>
          {canDelete ? (
            <Card>
              <CardHeader>
                <CardTitle>
                  {(await getTranslations('loyalty.customer.accountDeletion'))('title')}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <CustomerDeletionRequestForm />
              </CardContent>
            </Card>
          ) : (
            <p className="text-sm text-neutral-600">{profileT('accountDeletionUnavailable')}</p>
          )}
        </section>
      )}
    </div>
  );
}
