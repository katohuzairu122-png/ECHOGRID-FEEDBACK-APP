import { keepStaffSurfacesOffCashierHost } from '@/lib/cashier/host-guard';
import { redirect } from 'next/navigation';
import { hasSession, isImpersonating } from '@/lib/session';
import { getTranslations } from 'next-intl/server';
import { WorkspaceShell } from '@/components/workspace/workspace-shell';
import { getBusinesses, getActiveBusinessQuiet } from '@/lib/business';
import { DashboardNav, authorizedBusinessItems } from './dashboard-nav';
import { ContextTitle } from '@/components/workspace/context-title';
import { FeatureMenu, type ServerFeatureMenu } from '@/components/workspace/feature-menu';
import { ImpersonationBanner } from './impersonation-banner';
import { getCurrentUser } from '@/lib/platform';
import { businessLanding, classifyWorkspace, getMyAccess } from '@/lib/permissions';
import { COMMUNITY_HOME } from '@/lib/workspace-guard';
import { OperationalInboxBadge } from '@/components/workspace/operational-inbox-badge';
import { GuidanceProvider } from '@/components/guidance/guidance-provider';
import { GuidanceLauncher } from '@/components/guidance/guidance-launcher';
import { businessGuidance } from '@/lib/guidance/server';
import { loyaltySections } from './loyalty/loyalty-subnav';
import { RELOCATED_LOYALTY_HREFS } from './loyalty/loyalty-navigation';
import { NETWORK_ROOT, networkEntries } from '@/lib/network-navigation';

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
/** Owner instruction 2027-01-02: Community pages show only the platform name in the header; the section itself is the first tab. Brand names are not translated. */
const PLATFORM_TITLE = 'Tentaship Loyalty';

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  await keepStaffSurfacesOffCashierHost();
  if (!(await hasSession())) {
    redirect('/login');
  }

  const [impersonating, t, businesses, business, user, access] = await Promise.all([
    isImpersonating(), getTranslations('common.workspace'),
    getBusinesses().catch(() => []),
    getActiveBusinessQuiet(),
    getCurrentUser().catch(() => null),
    getMyAccess(),
  ]);
  // NAV-D03: Console routes by authenticated account: platform admins to /platform, business staff to the business console.
  const kind = classifyWorkspace(access);
  const platformConsole = Boolean(user?.platformRole);
  const home = businessLanding(access);

  const prepared = await authorizedBusinessItems(platformConsole);
  const registry = prepared.items;
  const guidancePromise = businessGuidance({
    userId: user?.id, businessId: business?.id, access, authorizedHrefs: registry.map((item) => item.href), impersonating,
  }).catch(() => null);
  // GUIDED-UX-01B: Loyalty and Community feature menus reuse the sections those features already show (same permission filter and labels).
  const featureMenus: ServerFeatureMenu[] = [];
  let networkMenuLabels: { header: string; allWorkspaces: string } | null = null;
  if (kind === 'management' && !impersonating) {
    const [tl, tc, tn, tnav] = await Promise.all([getTranslations('loyalty.staff.subnav'), getTranslations('businessCommunity.tabs'), getTranslations('b2b.nav'), getTranslations('dashboard.nav')]);
    networkMenuLabels = { header: tn('header'), allWorkspaces: tn('allWorkspaces') };
    featureMenus.push(
      { id: 'loyalty', root: '/dashboard/loyalty', label: tl('navigationLabel'),
        excludedHrefs: [...RELOCATED_LOYALTY_HREFS, '/dashboard/loyalty/scan'],
        entries: loyaltySections(access).map(({ href, key, matchHrefs }) => ({ href, label: tl(key), matchHrefs })) },
      { id: 'community', root: COMMUNITY_HOME, label: tc('label'), entries: [
        { href: '/dashboard/community', label: tnav('community') }, { href: '/dashboard/community/participation', label: tc('participation') },
        { href: '/dashboard/community/posts', label: tc('posts') }, { href: '/dashboard/community/insights', label: tc('insights') }, { href: '/dashboard/community/notices', label: tc('notices') },
      ] },
    );
    // TSL-UX-B2B-R01A: the Business Network contextual menu (registry-driven; the same destinations as its desktop panel) in the two-level drawer.
    if (access.permissions.has('b2b:view')) {
      featureMenus.push({ id: 'network', root: NETWORK_ROOT, label: tn('header'), hierarchical: true,
        entries: networkEntries(access.permissions).map((entry) => ({ href: entry.href, label: tn(entry.id), matchHrefs: entry.owns })) });
    }
  }
  const roots = [home, COMMUNITY_HOME, '/dashboard/loyalty', '/dashboard/loyalty/overview', '/dashboard/messages'];
  // UGS-01A: guidance context (opaque scope, eligible tutorials). Optional: a failure never makes the workspace unavailable.
  const guidance = await guidancePromise;

  const shell = (
    <WorkspaceShell
      density="compact"
      wrapToolbar
      themeInMenu
      navigation={
        <DashboardNav
          platformConsole={platformConsole}
          prepared={prepared}
          {...(business ? { businessName: business.name, activeBusinessId: business.id } : {})}
          businesses={businesses}
        />
      }
      back={{ home, label: t('back'), roots }}
      skipLabel={t('skip')}
      context={
        <>
          <ContextTitle mobileBrand brandTitle={PLATFORM_TITLE} items={registry.map(({ href, label }) => ({ href, label: networkMenuLabels && href === NETWORK_ROOT ? networkMenuLabels.header : href === COMMUNITY_HOME ? PLATFORM_TITLE : label }))} fallback={t('business')} />
          <FeatureMenu authorizedHrefs={registry.map((item) => item.href)} menus={featureMenus} workspaces={registry.filter((item) => !item.menuOnly).map(({ href, label }) => ({ href, label }))} {...(networkMenuLabels ? { allWorkspacesLabel: networkMenuLabels.allWorkspaces } : {})} />
          {business && !impersonating && kind === 'management' && access.permissions.has('notifications:view') && access.permissions.has('loyalty:accounts:view') && (
            <OperationalInboxBadge key={business.id} scope="business" businessId={business.id} compact />
          )}
          {guidance && <GuidanceLauncher />}
        </>
      }
    >
      {impersonating && <ImpersonationBanner />}
      {children}
    </WorkspaceShell>
  );
  return guidance ? (
    <GuidanceProvider key={guidance.scope} workspace="business" {...guidance}>{shell}</GuidanceProvider>
  ) : shell;
}
