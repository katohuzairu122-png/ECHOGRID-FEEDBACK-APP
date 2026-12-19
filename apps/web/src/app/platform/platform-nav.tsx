import { getTranslations } from 'next-intl/server';
import type { CurrentUserDto } from '@echo-grid-feedback/shared-types';
import { logoutAction } from '@/lib/actions/auth';
import { Badge, Button } from '@/components/ui';
import { PreviewLanguageSelector } from '@/components/preview-language-selector';
import { ThemeToggle } from '@/components/theme/theme-toggle';
import { WorkspaceNavigation } from '@/components/workspace/workspace-navigation';
import { DEPARTMENT_IDS, workspacesFor, type ConsoleControls } from '@/lib/platform-console';

/** Deployment controls that gate a workspace's listing (the API and page still enforce their own gates). */
export const consoleControls = (): ConsoleControls => ({
  GOV_ENG_SUPPORT_WEB_ENABLED: process.env.GOV_ENG_SUPPORT_WEB_ENABLED === 'true',
  QUALITY_REPORTS_ENABLED: process.env.QUALITY_REPORTS_ENABLED === 'true',
  TRANSLATION_GOVERNANCE_ENABLED: process.env.TRANSLATION_GOVERNANCE_ENABLED === 'true',
});

const PRIMARY_HREFS = [
  '/platform',
  '/platform/businesses',
  '/platform/customers',
  '/platform/customers/reports',
];

type PlatformRole = NonNullable<CurrentUserDto['platformRole']>;
/** Display label of a registry workspace (shared by the navigation and the dashboard categories). */
export async function workspaceLabeller(): Promise<(key: string) => string> {
  const t = await getTranslations('platform.nav');
  const tc = await getTranslations('platform.console');
  const ts = await getTranslations('common.tentashipCampaign');
  return (key) =>
    key === 'console:shuffle'
      ? ts('title')
      : key.startsWith('console:')
        ? tc(`workspaces.${key.slice(8)}` as 'workspaces.support')
        : t(key as 'directory');
}

export async function PlatformNav({ role }: { role: PlatformRole }) {
  const t = await getTranslations('platform.nav');
  const tc = await getTranslations('platform.console');
  const controls = consoleControls();
  const labelOf = await workspaceLabeller();
  const cc = await getTranslations('platform.console.cc');
  // ADMIN-UX-01J: the five primary entries are Overview, Businesses, Customers, Reports and More; the registry stays the single source of every workspace.
  const primaryLabels: Record<string, string> = {
    '/platform': t('overview'),
    '/platform/businesses': cc('businesses'),
    '/platform/customers/reports': t('reports'),
  };
  const items = DEPARTMENT_IDS.flatMap((id) =>
    workspacesFor(id, role, controls).map((w) => ({
      href: w.href,
      label: primaryLabels[w.href] ?? labelOf(w.label),
      icon: w.icon,
    })),
  );
  const groups = DEPARTMENT_IDS.flatMap((id) => {
    const hrefs = workspacesFor(id, role, controls).map((w) => w.href);
    return hrefs.length ? [{ id, label: tc(`departments.${id}`), hrefs }] : [];
  });
  return (
    <WorkspaceNavigation
      home="/platform"
      label={t('brand')}
      menuLabel={t('menu')}
      moreLabel={t('more')}
      closeLabel={t('close')}
      groups={groups}
      primaryHrefs={PRIMARY_HREFS}
      items={[...items, { href: '/dashboard', label: t('backToDashboard'), icon: 'arrow' }]}
      utilities={
        <>
          <div className="flex items-center gap-2" data-account-controls="">
            <PreviewLanguageSelector toolbar />
            <ThemeToggle className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-current/20 hover:bg-current/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600" />
          </div>
          <Badge variant="accent">{t('roleLabels.' + role)}</Badge>
          <form action={logoutAction}>
            <Button type="submit" variant="ghost">
              {t('logout')}
            </Button>
          </form>
        </>
      }
    />
  );
}
