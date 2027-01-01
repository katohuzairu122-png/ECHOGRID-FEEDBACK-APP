import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { getMyAccess } from '@/lib/permissions';
import { networkEntries } from '@/lib/network-navigation';
import { NetworkContextNav } from '@/components/network/network-context-nav';

/**
 * TSL-UX-B2B-R01A: the persistent Business Network workspace. It stays mounted while the merchant moves between the workspace's own routes
 * (a layout is not re-rendered by client navigation), so opening or collapsing the panel never makes a request and the page reads happen per route,
 * not once for the whole workspace. The panel lists destinations by permission only; every route keeps its own authentication, permission,
 * participation and plan checks and shows its own state.
 */
export default async function NetworkLayout({ children }: { children: ReactNode }) {
  const access = await getMyAccess();
  if (!access.permissions.has('b2b:view')) return children;
  const t = await getTranslations('b2b.nav');
  const items = networkEntries(access.permissions).map((entry) => ({ id: entry.id, href: entry.href, label: t(entry.id) }));
  return (
    <div className="flex items-start gap-4 lg:px-4 lg:pt-4" data-testid="network-workspace">
      <NetworkContextNav title={t('header')} label={t('contextLabel')} collapseLabel={t('collapse')} expandLabel={t('expand')} items={items} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
