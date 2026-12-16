import { getTranslations } from 'next-intl/server';
import type { CurrentUserDto } from '@echo-grid-feedback/shared-types';
import { logoutAction } from '@/lib/actions/auth';
import { Badge, Button } from '@/components/ui';
import { WorkspaceNavigation } from '@/components/workspace/workspace-navigation';
import { DEPARTMENT_IDS, workspacesFor, type ConsoleControls } from '@/lib/platform-console';

/** Deployment controls that gate a workspace's listing (the API and page still enforce their own gates). */
export const consoleControls = (): ConsoleControls => ({ GOV_ENG_SUPPORT_WEB_ENABLED: process.env.GOV_ENG_SUPPORT_WEB_ENABLED === 'true', QUALITY_REPORTS_ENABLED: process.env.QUALITY_REPORTS_ENABLED === 'true', TRANSLATION_GOVERNANCE_ENABLED: process.env.TRANSLATION_GOVERNANCE_ENABLED === 'true' });

type PlatformRole = NonNullable<CurrentUserDto['platformRole']>;
export async function PlatformNav({ role }: { role: PlatformRole }) {
  const t = await getTranslations('platform.nav');
  const tc = await getTranslations('platform.console');
  const ts = await getTranslations('common.tentashipCampaign');
  const controls = consoleControls();
  const labelOf = (key: string) => (key === 'console:shuffle' ? ts('title') : key.startsWith('console:') ? tc(`workspaces.${key.slice(8)}` as 'workspaces.support') : t(key as 'directory'));
  const items = DEPARTMENT_IDS.flatMap((id) => workspacesFor(id, role, controls).map((w) => ({ href: w.href, label: labelOf(w.label), icon: w.icon })));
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
      items={[...items, { href: '/dashboard', label: t('backToDashboard'), icon: 'arrow' }]}
      utilities={
        <>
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
