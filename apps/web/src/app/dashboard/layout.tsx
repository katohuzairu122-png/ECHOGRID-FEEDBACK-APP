import { BusinessIdentity } from '@/components/workspace/business-identity';
import { ToolbarMenu } from '@/components/ds/toolbar-menu';
import { ThemeToggle } from '@/components/theme/theme-toggle';
import { PreviewLanguageSelector } from '@/components/preview-language-selector';
import { keepStaffSurfacesOffCashierHost } from '@/lib/cashier/host-guard';
import { redirect } from 'next/navigation';
import { hasSession, isImpersonating } from '@/lib/session';
import { getTranslations } from 'next-intl/server';
import { WorkspaceShell } from '@/components/workspace/workspace-shell';
import { BusinessSwitcher } from './business-switcher';
import { getBusinesses, getActiveBusinessQuiet } from '@/lib/business';
import { DashboardNav } from './dashboard-nav';
import { ImpersonationBanner } from './impersonation-banner';
import { getCurrentUser } from '@/lib/platform';
import { canViewCommunityHub, classifyWorkspace, getMyAccess } from '@/lib/permissions';
import { COMMUNITY_HOME, OVERVIEW_HOME, CASHIER_HOME } from '@/lib/workspace-guard';
import { ConsoleButton } from '@/components/workspace/console-button';
import { OperationalInboxBadge } from '@/components/workspace/operational-inbox-badge';

/**
 * Defense-in-depth: middleware.ts already redirects unauthenticated
 * requests before they get this far, but this layout re-checks so the
 * dashboard is never one middleware config mistake away from being
 * unprotected.
 *
 * isImpersonating() (Platform Admin Console Block 7) is a free cookie
 * presence check, same cost class as hasSession() above -- the banner
 * component it conditionally mounts is what pays for the /auth/me call
 * that gets the impersonated user's name/email, and only when actually
 * impersonating, not on every dashboard page load for every ordinary user.
 */
export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  await keepStaffSurfacesOffCashierHost();
  if (!(await hasSession())) {
    redirect('/login');
  }

  const impersonating = await isImpersonating();
  const t = await getTranslations('common.workspace');
  const [businesses, business, user, access] = await Promise.all([
    getBusinesses().catch(() => []),
    getActiveBusinessQuiet(),
    getCurrentUser().catch(() => null),
    getMyAccess(),
  ]);
  // NAV-D03: Console routes by authenticated account: platform admins to /platform, business staff to the business console.
  const kind = classifyWorkspace(access);
  const platformConsole = Boolean(user?.platformRole);
  const home =
    kind === 'cashier' ? CASHIER_HOME : canViewCommunityHub(access) ? COMMUNITY_HOME : OVERVIEW_HOME;

  return (
    <WorkspaceShell
      density="compact"
      wrapToolbar
      home={{ href: home, label: business?.name ?? t('business') }}
      navigation={<DashboardNav platformConsole={platformConsole} {...(business ? { businessName: business.name } : {})} />}
      back={{ home, label: t('back') }}
      skipLabel={t('skip')}
      themeInMenu
      context={
        <>
          <BusinessIdentity name={business?.name ?? t('business')} />
          {business && !impersonating && kind === 'management' && access.permissions.has('notifications:view') && access.permissions.has('loyalty:accounts:view') && (
            <OperationalInboxBadge key={business.id} scope="business" businessId={business.id} compact />
          )}
          <ToolbarMenu label={t('more')}>
            <div className="flex items-center gap-2">
              <PreviewLanguageSelector toolbar />
              <ThemeToggle className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-current/20 hover:bg-current/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600" />
            </div>
            {business && <BusinessSwitcher businesses={businesses} activeBusinessId={business.id} />}
            {kind === 'management' && (
              <ConsoleButton
                href={platformConsole ? '/platform' : OVERVIEW_HOME}
                label={platformConsole ? t('platformConsole') : t('businessConsole')}
              />
            )}
          </ToolbarMenu>
        </>
      }
    >
      {impersonating && <ImpersonationBanner />}
      {children}
    </WorkspaceShell>
  );
}
