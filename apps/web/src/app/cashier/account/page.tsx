import { getTranslations } from 'next-intl/server';
import { CashierShell } from '@/components/cashier/cashier-shell';
import styles from '@/components/cashier/cashier-task.module.css';
import { getCashierContext } from '@/lib/cashier/session';
import { cashierLogoutAction } from '@/lib/cashier/actions';
import { CashierInstall } from '@/components/cashier/cashier-install';
import { Button } from '@/components/ui';
import { PreviewLanguageSelector } from '@/components/preview-language-selector';
import { ThemeToggle } from '@/components/theme/theme-toggle';
import { CashierReportIssue } from '@/components/cashier/cashier-report-issue';
import { isQualityReportsPanelEnabled } from '@/lib/quality-report';

async function AccountScreen() {
  const ctx = await getCashierContext();
  const t = await getTranslations('cashier.account');
  if (!ctx) return null;
  const row = (label: string, value: string) => (
    <div className={styles.detailRow}>
      <dt>{label}</dt>
      <dd>
        <bdi>{value}</bdi>
      </dd>
    </div>
  );
  return (
    <section className={styles.taskPage}>
      <header className={styles.pageHeading}>
        <h1>{t('title')}</h1>
        <p>{t('sessionHint')}</p>
      </header>
      <div className={styles.grid}>
        <section className={styles.panel} aria-labelledby="cashier-device-session-heading">
          <h2 className={styles.panelHeading} id="cashier-device-session-heading">
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              width="23"
              height="23"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="3" y="4" width="18" height="12" rx="2" />
              <path d="M12 16v4m-4 0h8" />
            </svg>
            <span>{t('sessionHeading')}</span>
          </h2>
          <dl className={styles.details}>
            {row(t('business'), ctx.businessName ?? t('unavailable'))}
            {row(t('branch'), ctx.branchName ?? t(ctx.branchId ? 'unavailable' : 'branchWide'))}
            {row(t('device'), ctx.deviceLabel ?? t('noDevice'))}
          </dl>
          {/* OD-03: language and appearance live here (the cashier's account menu), not in the transaction header. */}
          <div className="mt-3 flex items-center gap-2" data-account-controls="">
            <PreviewLanguageSelector toolbar />
            <ThemeToggle className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-current/20" />
          </div>
          <form action={cashierLogoutAction} className={styles.actions}>
            <Button type="submit" variant="outline" className={styles.taskAction}>
              {t('signOut')}
            </Button>
            <p className={styles.muted}>{t('signOutHint')}</p>
          </form>
        </section>
        <section className={styles.panel} aria-labelledby="cashier-device-install-heading">
          <h2 className={styles.panelHeading} id="cashier-device-install-heading">
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              width="23"
              height="23"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4" />
            </svg>
            <span>{t('install.title')}</span>
          </h2>
          <CashierInstall
            copy={{
              button: t('install.button'),
              installed: t('install.installed'),
              ios: t('install.ios'),
              manual: t('install.manual'),
            }}
          />
        </section>
        {isQualityReportsPanelEnabled() ? <CashierReportIssue /> : null}
      </div>
    </section>
  );
}

export default function CashierAccountPage() {
  return (
    <CashierShell>
      <AccountScreen />
    </CashierShell>
  );
}
