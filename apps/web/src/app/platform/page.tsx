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
          <ul className="mt-2 flex flex-col gap-2">
            {adminCategoriesFor(role, consoleControls()).map((category) => (
              <li key={category.id}>
                <details data-testid={`admin-category-${category.id}`} className="group rounded-lg border border-neutral-200">
                  <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-3 py-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 [&::-webkit-details-marker]:hidden">
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-neutral-900">{tc(`adminCategories.${category.id}`)}</span>
                      <span className="block truncate text-xs text-neutral-600">{category.workspaces.map((w) => label(w.label)).join(' · ')}</span>
                    </span>
                    <span aria-hidden="true" className="text-neutral-500 transition-transform group-open:rotate-90">›</span>
                  </summary>
                  <ul className="border-t border-neutral-100">
                    {category.workspaces.map((w) => (
                      <li key={w.href}>
                        <Link href={w.href} className="flex min-h-11 items-center px-3 py-2 text-sm text-neutral-900 hover:bg-neutral-50 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-600">
                          {label(w.label)}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </details>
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
