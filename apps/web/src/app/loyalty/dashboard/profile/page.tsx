import { getTranslations } from 'next-intl/server';
import { loadGlobalProfile } from '@/lib/global-profile-server';
import { loadCustomerLinkStatus } from '@/lib/identity-link-status';
import { LinkedAccountsCard } from '@/components/account/linked-accounts-card';
import { identityName } from '@/lib/profile-identity';
import { ProfileAvatar } from '@/components/profile/profile-avatar';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';
import { GlobalProfileForm } from './profile-form';
import { CustomerAccountSections } from './customer-account-sections';
import { isCustomerDeletionWebEnabled } from '@/lib/customer-deletion-config';

export const dynamic = 'force-dynamic';

/**
 * PROF-02: "My profile": how the customer appears on the platform (display name, short bio, avatar). The profile is private to
 * the customer; a business sees only the display name and avatar of its own members. The same destination also groups
 * the customer's account, security and privacy controls. When the profile service is not available the page says so
 * instead of showing an empty form.
 */
export default async function CustomerProfilePage() {
  const [t, profile, linkStatus] = await Promise.all([
    getTranslations('loyalty.customer.profile'),
    loadGlobalProfile(),
    loadCustomerLinkStatus(),
  ]);
  const name = identityName(profile);
  return (
    <section className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold text-neutral-900">{t('title')}</h1>
        <p className="mt-1 text-sm text-neutral-600">{t('description')}</p>
      </div>
      <nav aria-label={t('sectionsLabel')} className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          ['#edit-profile', t('editTitle')],
          ['#account-information', t('accountInformation')],
          ['#password-security', t('passwordSecurity')],
          ['#privacy-permissions', t('privacyPermissions')],
          ['#notification-preferences', t('notifications')],
          ['#language-region', t('languageRegion')],
          ['#help-support', t('helpSupport')],
          ...(isCustomerDeletionWebEnabled()
            ? [['#account-management', t('accountManagement')]]
            : []),
        ].map(([href, label]) => (
          <a
            key={href}
            href={href}
            className="rounded-md border border-neutral-200 px-3 py-2 text-sm text-brand-700 hover:bg-neutral-50"
          >
            {label}
          </a>
        ))}
      </nav>
      {profile === null ? (
        <Card>
          <div id="edit-profile" />
          <CardHeader>
            <CardTitle>{t('unavailableTitle')}</CardTitle>
            <CardDescription>{t('unavailableBody')}</CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <>
          <section id="edit-profile" className="scroll-mt-24">
            <Card>
              <CardHeader>
                <CardTitle>{t('editTitle')}</CardTitle>
                <CardDescription>{t('privacy')}</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-5">
                <div className="flex items-center gap-4">
                  <ProfileAvatar avatarKey={profile.avatarKey} name={name} size={64} />
                  <div className="min-w-0">
                    <p className="truncate text-lg font-semibold text-neutral-900">
                      {name ?? t('noName')}
                    </p>
                    {profile.maskedLogin ? (
                      <p className="truncate text-sm text-neutral-600">
                        {t('signedInWith', { login: profile.maskedLogin })}
                      </p>
                    ) : null}
                  </div>
                </div>
                <GlobalProfileForm
                  displayName={profile.displayName}
                  bio={profile.bio}
                  avatarKey={profile.avatarKey}
                  fallbackName={profile.fullName}
                />
              </CardContent>
            </Card>
          </section>
          {linkStatus ? <LinkedAccountsCard side="customer" status={linkStatus} /> : null}
        </>
      )}
      <CustomerAccountSections />
    </section>
  );
}
