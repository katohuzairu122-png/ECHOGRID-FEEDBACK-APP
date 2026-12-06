import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ApiError } from '@/lib/api-error';
import { cashierApiFetch } from '@/lib/cashier/auth-api';
import {
  getCashierAccessToken,
  getCashierContext,
  getCashierRefreshToken,
} from '@/lib/cashier/session';
import { BranchSwitcher } from './branch-switcher';
import { CashierTabs } from './cashier-tabs';
import { OfflineBanner } from './offline-banner';
import { LogoMark } from '@/components/brand';
import { ThemeToggle } from '@/components/theme/theme-toggle';
import styles from './cashier-workspace.module.css';

/**
 * The cashier session gate and shell, wrapped around each signed-in cashier page. It is a component rather than a route
 * group layout on purpose: a `(group)` directory puts parentheses in the static chunk URLs, which Cloudflare's asset
 * serving redirects in an endless loop (found on the first staging deployment), so the cashier tree has no route groups.
 *
 * The cashier session gate. No refresh token: sign in. A refresh token but no access token (the 15-minute token
 * lapsed), or an access token the API no longer accepts (session revoked, access removed): the refresh route handler
 * decides, and sends a dead session to the sign-in. Business management is not reachable from here at all: the cashier
 * token can call only the API's eight cashier routes.
 */
export async function CashierShell({ children }: { children: React.ReactNode }) {
  if (!(await getCashierRefreshToken())) redirect('/cashier/login');
  if (!(await getCashierAccessToken())) redirect('/cashier/session/refresh');
  const ctx = await getCashierContext();
  // No usable context cookie: the refresh handler re-issues it from the session (and signs a dead session out).
  if (!ctx) redirect('/cashier/session/refresh');

  let userName: string | null = null;
  try {
    const me = await cashierApiFetch<{ fullName?: string }>('/auth/me');
    userName = me.fullName ?? null;
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) redirect('/cashier/session/refresh');
    // Any other failure (API unreachable) must not lock the cashier out of the screen; actions report their own errors.
  }

  const t = await getTranslations('cashier');
  return (
    <div className={styles.workspace}>
      <OfflineBanner title={t('offline.title')} body={t('offline.body')} />
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <div className={styles.mark} role="img" aria-label="Tentaship">
            <LogoMark size={92} />
          </div>
          <div className={styles.context}>
            <p className={styles.serving}>{t('header.servingAt')}</p>
            <p className={styles.location}>
              <bdi>{ctx.businessName ?? ''}</bdi>
              {ctx.branchName && <><span aria-hidden="true"> · </span><bdi>{ctx.branchName}</bdi></>}
            </p>
            {userName && <p className={styles.signedIn}>{t('header.signedInAs', { name: userName })}</p>}
          </div>
          <div className={styles.headerControls}>
            {/* Only a managed cashier with two or more assigned branches sees this. A single-branch account shows its branch and nothing to switch. */}
            {ctx.canSwitchBranch && ctx.branchId && (
              <BranchSwitcher
                currentBranchId={ctx.branchId}
                currentBranchName={ctx.branchName}
                copy={{
                  button: t('branchSwitch.button'),
                  title: t('branchSwitch.title'),
                  hint: t('branchSwitch.hint'),
                  current: t('branchSwitch.current'),
                  groupLabel: t('branchSwitch.groupLabel'),
                  confirm: t('branchSwitch.confirm'),
                  switching: t('branchSwitch.switching'),
                  loading: t('branchSwitch.loading'),
                  loadFailed: t('branchSwitch.loadFailed'),
                  retry: t('branchSwitch.retry'),
                  success: t('branchSwitch.success', { branch: '{branch}' }),
                  noChange: t('branchSwitch.noChange', { branch: '{branch}' }),
                  denied: t('branchSwitch.denied'),
                  conflict: t('branchSwitch.conflict'),
                  unavailable: t('branchSwitch.unavailable'),
                  close: t('branchSwitch.close'),
                }}
              />
            )}
            <ThemeToggle className={styles.theme} />
          </div>
        </div>
      </header>
      <main className={styles.content}>{children}</main>
      <CashierTabs
        label={t('header.nav')}
        tabs={[
          { href: '/cashier', label: t('header.serve'), icon: 'serve' },
          { href: '/cashier/redeem', label: t('header.redeem'), icon: 'redeem' },
          { href: '/cashier/account', label: t('header.account'), icon: 'device' },
        ]}
      />
    </div>
  );
}
