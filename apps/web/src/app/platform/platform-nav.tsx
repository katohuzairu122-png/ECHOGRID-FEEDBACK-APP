import { getTranslations } from 'next-intl/server';
import type { CurrentUserDto } from '@echo-grid-feedback/shared-types';
import { logoutAction } from '@/lib/actions/auth';
import { Badge, Button } from '@/components/ui';
import { WorkspaceNavigation } from '@/components/workspace/workspace-navigation';
import { moderationPath } from './network-moderation/moderation';

type PlatformRole = NonNullable<CurrentUserDto['platformRole']>;
export async function PlatformNav({ role }: { role: PlatformRole }) {
  const t = await getTranslations('platform.nav');
  return (
    <WorkspaceNavigation
      home="/platform"
      label={t('brand')}
      menuLabel={t('menu')}
      moreLabel={t('more')}
      closeLabel={t('close')}
      items={[
        { href: '/platform', label: t('brand'), icon: 'shield' },
        { href: '/platform/businesses', label: t('directory'), icon: 'store' },
        ...(role === 'billing'
          ? []
          : [{ href: '/platform/customers', label: t('customers'), icon: 'users' as const }]),
        ...(role === 'admin'
          ? [{ href: moderationPath, label: t('networkModeration'), icon: 'shield' as const }]
          : []),
        ...(role === 'admin'
          ? [{ href: '/platform/legal', label: t('legalAdmin'), icon: 'shield' as const }]
          : []),
        ...(role === 'support' || role === 'admin'
          ? [
              {
                href: '/platform/business-network',
                label: t('businessNetwork'),
                icon: 'users' as const,
              },
            ]
          : []),
        ...(role === 'admin'
          ? [{ href: '/platform/business-verifications', label: t('verification'), icon: 'shield' as const }]
          : []),
        ...(role==='admin'&&process.env.GOV_ENG_SUPPORT_WEB_ENABLED==='true'?[{href:'/platform/support',label:'Support',icon:'chat' as const}]:[]),
        { href: '/platform/audit-log', label: t('auditLog'), icon: 'chart' },
        { href: '/platform/billing', label: t('billing'), icon: 'settings' },
        { href: '/dashboard', label: t('backToDashboard'), icon: 'arrow' },
      ]}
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
