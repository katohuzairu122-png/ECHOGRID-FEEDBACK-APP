import { getTranslations } from 'next-intl/server';
import { loadGlobalProfile } from '@/lib/global-profile-server';
import { loadCustomerLinkStatus } from '@/lib/identity-link-status';
import { LinkedAccountsCard } from '@/components/account/linked-accounts-card';
import { identityName } from '@/lib/profile-identity';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';
import { GlobalProfileForm } from './profile-form';
import { GlobalAvatarForm } from './avatar-form';
import { ProfileCompleteness } from './profile-completeness';
import { LegacyHashRedirect } from './legacy-hash-redirect';
import { customerApiFetch } from '@/lib/customer-api-client';
import type { CustomerProfileDto } from '@/lib/customer-profile';

export const dynamic = 'force-dynamic';

/**
 * PROF-03: first "My profile" tab. How the customer appears on the platform (display name, short bio, avatar), private to the customer;
 * a business sees only the display name and avatar of its own members. Account, security, privacy, notifications, language, help and
 * account management are separate tabs (see layout.tsx). When the profile service is not available the page says so instead of
 * showing an empty form.
 */
export default async function CustomerProfilePage() {
  const [t, profile, linkStatus, account] = await Promise.all([
    getTranslations('loyalty.customer.profile'),
    loadGlobalProfile(),
    loadCustomerLinkStatus(),
    customerApiFetch<CustomerProfileDto>('/loyalty/me/profile'),
  ]);
  const name = identityName(profile);
  return (
    <div className="flex flex-col gap-6">
      <LegacyHashRedirect />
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
                <GlobalAvatarForm avatarKey={profile.avatarKey} name={name} maskedLogin={profile.maskedLogin} />
                <GlobalProfileForm
                  displayName={profile.displayName}
                  bio={profile.bio}
                />
              </CardContent>
            </Card>
          </section>
          {linkStatus ? <div id="linked-accounts"><LinkedAccountsCard side="customer" status={linkStatus} /></div> : null}
        </>
      )}
      <ProfileCompleteness
        input={{
          hasDisplayName: Boolean(profile?.displayName),
          hasAvatar: Boolean(profile?.avatarKey),
          emailVerified: account.emailVerified,
          phoneVerified: account.phoneVerified,
        }}
      />
    </div>
  );
}
