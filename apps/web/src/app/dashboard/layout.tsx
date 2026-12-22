import { keepStaffSurfacesOffCashierHost } from '@/lib/cashier/host-guard';
import { redirect } from 'next/navigation';
import { hasSession, isImpersonating } from '@/lib/session';
import { getTranslations } from 'next-intl/server';
import { WorkspaceShell } from '@/components/workspace/workspace-shell';
import { getBusinesses, getActiveBusinessQuiet } from '@/lib/business';
import { DashboardNav, authorizedBusinessItems } from './dashboard-nav';
import { ContextTitle } from '@/components/workspace/context-title';
import { ImpersonationBanner } from './impersonation-banner';
import { getCurrentUser } from '@/lib/platform';
import { classifyWorkspace, getMyAccess } from '@/lib/permissions';
import { managementHome } from '@/lib/workspace-access';
import { COMMUNITY_HOME, CASHIER_HOME } from '@/lib/workspace-guard';
import { GuidanceProvider } from '@/components/guidance/guidance-provider';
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
    kind === 'cashier' ? CASHIER_HOME : managementHome(access);

  const { items: registry } = await authorizedBusinessItems(platformConsole);
  const roots = [home, COMMUNITY_HOME, '/dashboard/loyalty', '/dashboard/messages'];

  const guidanceViewer = { audience: kind === 'cashier' ? ('cashier' as const) : ('management' as const), permissions: [...access.permissions] };
  const shell = (
    <WorkspaceShell
      density="compact"
      wrapToolbar
      themeInMenu
      navigation={
        <DashboardNav
          platformConsole={platformConsole}
          {...(business ? { businessName: business.name, activeBusinessId: business.id } : {})}
          businesses={businesses}
        />
      }
      back={{ home, label: t('back'), roots }}
      skipLabel={t('skip')}
      context={
        <>
          <ContextTitle items={registry.map(({ href, label }) => ({ href, label }))} fallback={t('business')} />
          {business && !impersonating && kind === 'management' && access.permissions.has('notifications:view') && access.permissions.has('loyalty:accounts:view') && (
            <OperationalInboxBadge key={business.id} scope="business" businessId={business.id} compact />
          )}
        </>
      }
    >
      {impersonating && <ImpersonationBanner />}
      {children}
    </WorkspaceShell>
  );
  // UGS-01A: guidance state is scoped to this account, business and workspace kind; an unconfirmed-permission session gets no guidance at all.
  return business && user && kind !== 'unavailable' ? (
    <GuidanceProvider scope={`business:${user.id}:${business.id}:${kind}`} viewer={guidanceViewer}>{shell}</GuidanceProvider>
  ) : shell;
}
