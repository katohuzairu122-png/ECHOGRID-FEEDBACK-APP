import { getTranslations } from 'next-intl/server';
import type { PlatformBusinessDto } from '@echo-grid-feedback/shared-types';
import Link from 'next/link';
import { apiFetch } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import { adminCategoriesFor } from '@/lib/platform-admin-workspaces';
import { consoleControls, workspaceLabeller } from './platform-nav';
import { CommandCentreStats } from './command-centre-stats';
import { RecentRegistrationAttention } from './recent-registration-attention';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';

const STATUS_BADGE_VARIANT: Record<PlatformBusinessDto['status'], 'success' | 'danger' | 'neutral'> = {
  active: 'success',
  suspended: 'danger',
  archived: 'neutral',
};

const STATUS_LABEL_KEYS: Record<PlatformBusinessDto['status'], string> = {
  active: 'statusLabels.active',
  suspended: 'statusLabels.suspended',
  archived: 'statusLabels.archived',
};

/**
 * The console's landing screen. Deliberately real content, not a static
 * placeholder -- Block 2's directory API already exists, so this shows the
 * 5 most recently created businesses as a genuinely useful at-a-glance view
 * rather than an empty shell waiting for Block 6. Block 6 replaces this
 * fixed 5-row preview with the full searchable/filterable/paginated
 * directory at its own route; this page keeps just the teaser once that
 * exists, matching dashboard/page.tsx's own "Branches" card, which links
 * out to the full branches screen rather than duplicating it.
 */
export default async function PlatformHomePage() {
  const t = await getTranslations('platform.home');
  const tc = await getTranslations('platform.console');
  const label = await workspaceLabeller();
  const user = await getCurrentUser();
  const role = user?.platformRole ?? null;
  const adminActivity = role === 'admin' && user?.impersonatedBy === null;
  const recent = adminActivity ? [] : await apiFetch<PlatformBusinessDto[]>('/platform/businesses?limit=5');

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold text-neutral-900">{t('title')}</h1>
        <p className="text-xs text-neutral-600">{t('description')}</p>
      </div>
      <CommandCentreStats />
      {adminActivity && <RecentRegistrationAttention />}
      {role ? (
        <section aria-labelledby="departments-title" data-testid="departments">
          <h2 id="departments-title" className="text-base font-semibold text-neutral-900">{tc('adminWorkspacesTitle')}</h2>
          <ul className="mt-2 grid grid-cols-2 gap-[var(--ds-gap)] md:grid-cols-3 xl:grid-cols-4" data-testid="workspace-grid">
            {adminCategoriesFor(role, consoleControls()).map((category) => (
              <li key={category.id}>
                <Link href={category.workspaces[0]!.href} data-testid={`admin-category-${category.id}`} className="flex h-full min-h-[var(--ds-control)] flex-col gap-0.5 rounded-[var(--ds-radius)] bg-current/5 p-[var(--ds-card-pad)] hover:bg-current/10 focus-visible:outline-[length:2px] focus-visible:outline-offset-2 focus-visible:outline-brand-600">
                  <span className="text-[length:var(--ds-text-body)] font-semibold leading-tight">{tc(`adminCategories.${category.id}`)}</span>
                  <span className="line-clamp-2 text-[length:var(--ds-text-secondary)] leading-snug opacity-75">{category.workspaces.map((w) => label(w.label)).join(' · ')}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {!adminActivity && <Card>
        <CardHeader>
          <CardTitle>{t('recentBusinessesTitle')}</CardTitle>
          <CardDescription>{t('recentBusinessesDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          {recent.length === 0 ? (
            <p className="text-sm text-neutral-500">{t('empty')}</p>
          ) : (
            <ul className="flex flex-col divide-y divide-neutral-100">
              {recent.map((business) => (
                <li key={business.id} className="flex items-center justify-between py-2">
                  <div>
                    <p className="text-sm font-medium text-neutral-900">{business.name}</p>
                    <p className="text-xs text-neutral-500">/{business.slug}</p>
                  </div>
                  <Badge variant={STATUS_BADGE_VARIANT[business.status]}>
                    {t(STATUS_LABEL_KEYS[business.status])}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>}
    </div>
  );
}
