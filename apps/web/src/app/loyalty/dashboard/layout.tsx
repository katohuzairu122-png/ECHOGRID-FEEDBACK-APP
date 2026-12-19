import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { hasCustomerSession } from '@/lib/customer-session';
import { customerLogoutAction } from '@/lib/actions/customer-auth';
import { Button } from '@/components/ui';
import { LanguageSelector } from '@/components/language-selector';
import { WorkspaceShell } from '@/components/workspace/workspace-shell';
import { WorkspaceNavigation } from '@/components/workspace/workspace-navigation';
import { isCustomerDeletionWebEnabled } from '@/lib/customer-deletion-config';
import { getCustomerDeletionStatus } from '@/lib/actions/customer-deletion';
import { loadGlobalProfile } from '@/lib/global-profile-server';
import { SignedInAs } from '@/components/profile/signed-in-as';
import { loadCustomerAcceptanceStatus } from '@/lib/legal/legal-acceptance-api';

/** Customer counterpart to app/dashboard/layout.tsx -- same defense-in-depth
 * shape (middleware already scopes /loyalty as public, so this layout is
 * the actual gate for the customer-authenticated subtree), separate cookie
 * check (hasCustomerSession, not hasSession). Async in part for
 * getTranslations() (i18n & Multi-Currency Block 6). */
export default async function LoyaltyDashboardLayout({ children }: { children: React.ReactNode }) {
  if (!(await hasCustomerSession())) {
    redirect('/loyalty/login');
  }

  if (isCustomerDeletionWebEnabled()) {
    const deletion = await getCustomerDeletionStatus();
    if (deletion.status === 'pending') redirect('/loyalty/deletion/pending');
  }

  // LEGAL-CENTER-01D: only when the acceptance gate is on; fails open on an error and sends the customer to review the current texts otherwise.
  const acceptance = await loadCustomerAcceptanceStatus('/loyalty/dashboard');
  if (acceptance?.required) redirect('/loyalty/accept-terms');

  const t = await getTranslations('loyalty.customer.shell');
  const messages = await getTranslations('loyalty.customer.messages');
  const rewardAlerts = await getTranslations('loyalty.customer.rewardNotifications');
  const shell = await getTranslations('common.workspace');
  const profile = await loadGlobalProfile();

  return (
    <WorkspaceShell
      density="compact"
      wrapToolbar
      home={{ href: '/loyalty/dashboard', label: shell('customer') }}
      footer={null}
      skipLabel={shell('skip')}
      context={
        <SignedInAs
          profile={profile}
          labels={{
            fallback: shell('customer'),
            signedInAs: t('signedInAs'),
            profile: t('myProfile'),
          }}
        />
      }
      navigation={
        <WorkspaceNavigation
          home="/loyalty/dashboard"
          label={shell('customer')}
          menuLabel={shell('menu')}
          moreLabel={shell('more')}
          closeLabel={shell('close')}
          persistentDarkChrome
          primaryHrefs={[
            '/loyalty/dashboard/community',
            '/loyalty/dashboard/messages',
            '/loyalty/dashboard/profile',
            '/loyalty/dashboard/qr',
          ]}
          menuHeader={
            <SignedInAs
              profile={profile}
              labels={{
                fallback: shell('customer'),
                signedInAs: t('signedInAs'),
                profile: t('myProfile'),
              }}
            />
          }
          items={[
            {
              href: '/loyalty/dashboard/community',
              label: shell('community'),
              icon: 'users',
            },
            {
              href: '/loyalty/dashboard/messages',
              label: messages('title'),
              icon: 'chat',
              badgeSource: 'customer-messages',
              activePathPattern: '^/loyalty/dashboard/[^/]+/messages$',
            },
            {
              href: '/loyalty/dashboard/notifications',
              label: rewardAlerts('navLabel'),
              icon: 'bell',
              badgeSource: 'customer-rewards',
            },
            { href: '/loyalty/dashboard/profile', label: t('myProfile'), icon: 'users' },
            { href: '/loyalty/dashboard/qr', label: shell('qr'), icon: 'qr' },
            {
              href: '/loyalty/dashboard/loyalties',
              label: t('brand'),
              icon: 'star',
            },
            { href: '/loyalty/dashboard/surveys', label: shell('surveys'), icon: 'chart' },
            { href: '/loyalty/dashboard/settlements', label: shell('settlements'), icon: 'gift' },
            { href: '/support', label: shell('support'), icon: 'chat' },
          ]}
          utilities={
            <>
              <LanguageSelector compact />
              <form action={customerLogoutAction}>
                <Button type="submit" variant="ghost">
                  {t('logout')}
                </Button>
              </form>
            </>
          }
        />
      }
    >
      {children}
    </WorkspaceShell>
  );
}
