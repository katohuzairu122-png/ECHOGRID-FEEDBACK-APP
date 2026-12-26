import { PreviewLanguageSelector } from '@/components/preview-language-selector';
import { keepStaffSurfacesOffCashierHost } from '@/lib/cashier/host-guard';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { hasSession } from '@/lib/session';
import { getCurrentUser } from '@/lib/platform';
import { buttonVariants } from '@/components/ui';
import { cn } from '@/lib/utils';
import { WorkspaceThemeRoot } from '@/components/workspace/workspace-theme';
import { WorkspaceShell } from '@/components/workspace/workspace-shell';
import { PlatformNav, consoleControls, workspaceLabeller } from './platform-nav';
import { CategoryTabs } from '@/components/workspace/category-tabs';
import { adminCategoriesFor } from '@/lib/platform-admin-workspaces';
import { PlatformToolbar } from './platform-toolbar';

/**
 * Three layers of gating, same defense-in-depth reasoning as
 * dashboard/layout.tsx plus one platform-specific layer on top:
 *   1. middleware.ts already redirects to /login if there's no refresh
 *      token at all (runs before this, Edge runtime).
 *   2. hasSession() re-checks here, same as dashboard/layout.tsx.
 *   3. getCurrentUser().platformRole -- unique to this layout. Unlike the
 *      business dashboard, which any authenticated user can reach, this
 *      section requires a platformRole the overwhelming majority of
 *      accounts don't have. A valid staff session alone is not enough, so
 *      this renders an explicit access-denied view rather than silently
 *      redirecting -- a silent bounce back to /dashboard would look like a
 *      bug ("why did clicking that link do nothing") rather than the
 *      correct, deliberate rejection it is.
 */
export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  await keepStaffSurfacesOffCashierHost();
  if (!(await hasSession())) {
    redirect('/login');
  }

  const user = await getCurrentUser();
  if (!user?.platformRole) {
    const t = await getTranslations('platform.accessDenied');
    return (
      <WorkspaceThemeRoot className="flex min-h-screen items-center justify-center bg-neutral-50 px-4 sm:px-6">
        <div className="max-w-sm text-center" data-testid="platform-access-denied">
          <h1 className="text-lg font-semibold text-neutral-900">{t('title')}</h1>
          <PreviewLanguageSelector />
          <p className="mt-2 text-sm text-neutral-500">{t('description')}</p>
          <Link href="/dashboard" className={cn(buttonVariants({ variant: 'outline' }), 'mt-6')}>
            {t('backToDashboard')}
          </Link>
        </div>
      </WorkspaceThemeRoot>
    );
  }

  const shell = await getTranslations('common.workspace');
  const tc = await getTranslations('platform.console');
  const labelOf = await workspaceLabeller();
  const groups = adminCategoriesFor(user.platformRole, consoleControls()).map((c) => ({
    id: c.id,
    label: tc(`adminCategories.${c.id}`),
    items: c.workspaces.map((w) => ({ href: w.href, label: labelOf(w.label) })),
  }));
  return (
    <WorkspaceShell
      density="compact"
      themeInMenu
      navigation={<PlatformNav role={user.platformRole} />}
      skipLabel={shell('skip')}
      back={{
        home: '/platform',
        label: shell('back'),
        roots: [
          '/platform',
          '/platform/businesses',
          '/platform/customers',
          '/platform/customers/reports',
        ],
      }}
      context={
        <PlatformToolbar role={user.platformRole} impersonating={user.impersonatedBy !== null} />
      }
    >
      <CategoryTabs label={tc('ws.categoryTabs')} groups={groups} />
      {children}
    </WorkspaceShell>
  );
}
