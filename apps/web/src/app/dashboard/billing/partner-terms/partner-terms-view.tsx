import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { buttonVariants } from '@/components/ui';
import styles from './partner-workspace.module.css';

export interface PartnerTermsDto {
  policyVersion: string;
  terms: string;
  termsDigest: string;
}
export interface PartnerEnrollment {
  status: 'active' | 'suspended' | 'left';
  policyVersion: string;
  acceptedAt: string;
  effectiveAt: string;
  suspendedAt: string | null;
}
export type PartnerStatusData =
  | { status: 'ready'; enrollment: PartnerEnrollment | null }
  | { status: 'forbidden' | 'unavailable' };
export type PartnerTermsData =
  | { status: 'ready'; data: PartnerTermsDto }
  | { status: 'forbidden' }
  | { status: 'unavailable' };

/** Read-only workspace. The terms remain byte-for-byte as served.
 * Recorded enrollment is separate from live eligibility, credits and future acquisition. */
export function PartnerTermsView({ result, enrollment = { status: 'unavailable' }, canViewSettlements = false }: {
  result: PartnerTermsData;
  enrollment?: PartnerStatusData;
  canViewSettlements?: boolean;
}) {
  const t = useTranslations('dashboard.billing');
  const loyalty = useTranslations('loyalty');
  const common = useTranslations('common');
  const legal = useTranslations('platform.legalAdmin');
  const format = useFormatter();
  const date = (at: string) => format.dateTime(new Date(at), 'short');
  const recorded = enrollment.status === 'ready' ? enrollment.enrollment : null;
  const statusLabel = enrollment.status !== 'ready' ? t('entitlements.state.unavailable')
    : recorded === null ? loyalty('customer.community.membership.status.absent')
    : loyalty('directory.status.' + recorded.status);
  return (
    <div className={styles.page}>
      <Link href="/dashboard/billing" className={styles.back}>{t('partner.back')}</Link>
      <header className={styles.hero}>
        <p className={styles.eyebrow}>Tentaship</p>
        <h1>{t('partner.linkTitle')}</h1>
        <p className={styles.description}>{t('partner.description')}</p>
      </header>
      {result.status !== 'ready' ? (
        <section role="status" data-state={result.status} className={styles.panel}>
          <p>{result.status === 'forbidden' ? t('partner.forbidden') : t('partner.unavailable')}</p>
          {result.status === 'unavailable' && <Link href="/dashboard/billing/partner-terms" className={styles.back}>{t('partner.retry')}</Link>}
        </section>
      ) : (
        <>
          <div className={styles.columns}>
            <section className={styles.panel} aria-labelledby="partner-enrollment-heading">
              <h2 id="partner-enrollment-heading">{t('partner.statusHeading')}</h2>
              <p data-testid="partner-status" data-state={enrollment.status === 'ready' ? recorded?.status ?? 'absent' : enrollment.status} className={styles.status}>
                {statusLabel}
              </p>
              {recorded && (
                <dl className={styles.facts}>
                  <div><dt>{t('partner.versionLabel')}</dt><dd><bdi>{recorded.policyVersion}</bdi></dd></div>
                  <div><dt>{common('tentashipCampaign.participation.accepted')}</dt><dd><time dateTime={recorded.acceptedAt}>{date(recorded.acceptedAt)}</time></dd></div>
                  <div><dt>{legal('effective')}</dt><dd><time dateTime={recorded.effectiveAt}>{date(recorded.effectiveAt)}</time></dd></div>
                  {recorded.suspendedAt && <div><dt>{loyalty('directory.status.suspended')}</dt><dd><time dateTime={recorded.suspendedAt}>{date(recorded.suspendedAt)}</time></dd></div>}
                </dl>
              )}
              {enrollment.status === 'unavailable' && <Link href="/dashboard/billing/partner-terms" className={styles.back}>{t('partner.retry')}</Link>}
            </section>
            <section className={styles.panel} aria-labelledby="partner-settlement-heading">
              <h2 id="partner-settlement-heading">{loyalty('staff.subnav.settlements')}</h2>
              {canViewSettlements ? <Link href="/dashboard/settlements" className={buttonVariants({ variant: 'outline' }) + ' ' + styles.action}>{loyalty('staff.subnav.settlements')}</Link>
                : <p className={styles.description}>{t('entitlements.state.unavailable')}</p>}
            </section>
            <section className={styles.panel} aria-labelledby="partner-commercial-heading">
              <h2 id="partner-commercial-heading">{t('activity.title')}</h2>
              <p className={styles.description}>{t('activity.body')}</p>
            </section>
          </div>
          <section className={styles.panel} aria-labelledby="partner-terms-heading">
            <div className={styles.termsHeader}>
              <h2 id="partner-terms-heading">{t('partner.termsHeading')}</h2>
              <p className={styles.version}>{t('partner.versionLabel')}: <bdi data-testid="policy-version">{result.data.policyVersion}</bdi></p>
            </div>
            <p data-testid="terms-text" className={styles.terms} lang="en" dir="ltr">{result.data.terms}</p>
            <details className={styles.details}>
              <summary>{t('partner.digestLabel')}</summary>
              <code data-testid="terms-digest" dir="ltr" className={styles.digest}>{result.data.termsDigest}</code>
            </details>
          </section>
        </>
      )}
    </div>
  );
}
