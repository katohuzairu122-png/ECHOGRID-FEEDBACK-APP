import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { LoyaltyAccountDto, LoyaltyTransactionDto } from '@echo-grid-feedback/shared-types';
import { getActiveBusiness } from '@/lib/business';
import { getMyAccess } from '@/lib/permissions';
import { managementGate } from '@/lib/workspace-guard';
import { apiFetch, ApiError } from '@/lib/api-client';
import { RestrictedPanel } from '@/components/workspace/restricted-panel';
import { buttonVariants } from '@/components/ui';
import { AccountOperations } from './account-operations';
import styles from './account-workspace.module.css';

type Workspace = {
  account: Pick<LoyaltyAccountDto, 'id' | 'businessId' | 'customerId' | 'points' | 'visitCount' | 'lastVisitAt' | 'status'>;
  membershipStatus: 'pending' | 'active' | 'suspended' | 'left' | 'business_exited' | 'closed';
  membershipDates: Record<'joined' | 'left' | 'suspended' | 'business_exited' | 'closed', string | null>;
  customerName: string | null;
};
const PAGE_SIZE = 20;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function CustomerAccountWorkspace({ params, searchParams }: {
  params: Promise<{ accountId: string }>;
  searchParams: Promise<{ offset?: string }>;
}) {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const blocked = await managementGate();
  if (blocked) return blocked;
  const access = await getMyAccess();
  if (!access.known || !access.permissions.has('loyalty:accounts:view')) notFound();
  const { accountId } = await params;
  if (!UUID.test(accountId)) notFound();
  const rawOffset = Number((await searchParams).offset ?? 0);
  const offset = Number.isSafeInteger(rawOffset) && rawOffset >= 0 && rawOffset <= 100000 && rawOffset % PAGE_SIZE === 0 ? rawOffset : 0;
  const path = '/loyalty/accounts/' + accountId;
  const options = { businessId: business.id, cache: 'no-store' as const };
  let workspace: Workspace;
  let history: LoyaltyTransactionDto[];
  try {
    workspace = await apiFetch<Workspace>(path + '/workspace', options);
    if (workspace.account.id !== accountId || workspace.account.businessId !== business.id) notFound();
    history = await apiFetch<LoyaltyTransactionDto[]>(path + '/transactions?limit=' + (PAGE_SIZE + 1) + '&offset=' + offset, options);
    if (history.some((entry) => entry.loyaltyAccountId !== accountId)) notFound();
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) redirect('/login');
    if (error instanceof ApiError && (error.status === 403 || error.status === 404)) notFound();
    // Preserve Next's notFound control flow and unexpected programming errors.
    if (!(error instanceof ApiError)) throw error;
    return <RestrictedPanel variant="unavailable" />;
  }
  const [t, format] = await Promise.all([getTranslations('loyalty'), getFormatter()]);
  const { account, membershipStatus, customerName } = workspace;
  const label = customerName ?? t('directory.unnamed');
  const href = '/dashboard/loyalty/accounts/' + accountId;
  const typeLabels: Record<LoyaltyTransactionDto['type'], string> = {
    checkin: t('customer.checkin.checkIn'),
    purchase: t('staff.accountDialog.purchaseTab'),
    redemption: t('staff.subnav.redeem'),
    referral_bonus: t('staff.settings.referralBonusLabel'),
    birthday_bonus: t('staff.settings.birthdayBonusLabel'),
    adjustment: t('staff.accountDialog.adjustTab'),
  };
  const canPurchase = access.permissions.has('loyalty:serve') && membershipStatus === 'active' && account.status === 'active';
  const canAdjust = access.permissions.has('loyalty:adjust');

  const initials = customerName?.trim().split(/\s+/u).filter(Boolean).slice(0, 2).map(word => Array.from(word)[0]).join('').toLocaleUpperCase() || '•';
  const hasOperations = canPurchase || canAdjust;
  const joined = workspace.membershipDates?.joined;

  return (
    <div className={styles.page}>
      <Link className={styles.breadcrumb} href="/dashboard/loyalty">
        <span aria-hidden="true" className="rtl:rotate-180">←</span>{t('staff.subnav.accounts')}
      </Link>
      <section className={styles.hero} aria-labelledby="customer-account-name">
        <div className={styles.heroTop}>
          <div className={styles.identity}>
            <div className={styles.avatar} aria-hidden="true"><bdi>{initials}</bdi></div>
            <div className="min-w-0">
              <p className={styles.eyebrow}><bdi>{business.name}</bdi> · {t('staff.accounts.sectionLabel')}</p>
              <h1 id="customer-account-name" className={styles.name}><bdi>{label}</bdi></h1>
              <span className={styles.badge} data-active={membershipStatus === 'active' && account.status === 'active'}>
                <span className={styles.dot} aria-hidden="true" />
                {t('directory.status.' + membershipStatus)}
              </span>
              {account.status === 'suspended' && <span className={styles.badge}>{t('staff.accounts.suspended')}</span>}
            </div>
          </div>
          <div className={styles.quickLinks}>
            <Link href={href + '/rewards'} className={buttonVariants({ variant: 'outline' })}>{t('customer.rewardWallet.businessRewards')}</Link>
          </div>
        </div>
        <dl className={styles.metrics}>
          <div className={styles.metric + ' ' + styles.balance}>
            <dt>{t('staff.accounts.pointsLabel')}</dt><dd>{format.number(account.points)}</dd>
          </div>
          <div className={styles.metric}>
            <dt>{t('staff.serve.card.visits')}</dt><dd>{format.number(account.visitCount)}</dd>
          </div>
          <div className={styles.metric}>
            <dt>{t('directory.columns.joined')}</dt>
            <dd className={styles.date}>{joined ? <time dateTime={joined}>{format.dateTime(new Date(joined), 'short')}</time> : '—'}</dd>
          </div>
        </dl>
      </section>

      <div className={hasOperations ? styles.columns : undefined}>
        {hasOperations && (
          <section className={styles.panel} aria-labelledby="customer-account-actions">
            <h2 id="customer-account-actions">{t('staff.accountDialog.manageTrigger')}</h2>
            <p className={styles.description}>{t('staff.accountDialog.description')}</p>
            <AccountOperations key={accountId + ':' + canPurchase + ':' + canAdjust} accountId={accountId} canPurchase={canPurchase} canAdjust={canAdjust} />
          </section>
        )}
        <section className={styles.panel + ' ' + styles.membership} aria-labelledby="customer-membership-details">
          <h2 id="customer-membership-details">{t('directory.columns.status')}</h2>
          <p className={styles.eyebrow}>
            {account.lastVisitAt ? t('staff.serve.card.lastVisit', { date: format.dateTime(new Date(account.lastVisitAt), 'short') }) : t('staff.accounts.noVisits')}
          </p>
          <dl>
            {(['left', 'suspended', 'business_exited', 'closed'] as const).map(event => {
              const at = workspace.membershipDates?.[event];
              return at ? <div key={event}>
                <dt>{t('directory.status.' + event)}</dt>
                <dd><time dateTime={at}>{format.dateTime(new Date(at), 'short')}</time></dd>
              </div> : null;
            })}
          </dl>
          {membershipStatus !== 'active' && <p role="status" className={styles.notice}>{t('customer.rewardWallet.membershipUnavailable')}</p>}
          <Link href={href + '/rewards'} className={buttonVariants({ variant: 'outline' }) + ' min-h-11 text-center whitespace-normal'}>
            {t('staff.subnav.rewards')}
          </Link>
        </section>
      </div>

      <section className={styles.panel + ' ' + styles.history} aria-labelledby="customer-account-history">
        <h2 id="customer-account-history">{t('customer.businessDashboard.recentActivityHeading')}</h2>
        {history.length === 0 ? <p className={styles.description}>{t('customer.qrActivity.empty')}</p> : (
          <ul>
            {history.slice(0, PAGE_SIZE).map(entry => (
              <li key={entry.id} className={styles.entry}>
                <div className="min-w-0">
                  <p className={styles.entryName}>{typeLabels[entry.type] ?? entry.type}</p>
                  <time dateTime={entry.createdAt} className={styles.entryMeta}>{format.dateTime(new Date(entry.createdAt), 'short')}</time>
                  {entry.notes && <p dir="auto" className={styles.entryMeta}>{entry.notes}</p>}
                  {entry.purchaseAmount !== null && <p className={styles.entryMeta}>{t('staff.accountDialog.purchaseAmountLabel')}: <bdi>{entry.purchaseAmount}</bdi></p>}
                </div>
                <div className={styles.entryAmount} data-positive={entry.points > 0}>
                  <bdi>{format.number(entry.points, { signDisplay: 'exceptZero' })}</bdi> {t('directory.columns.points')}
                </div>
              </li>
            ))}
          </ul>
        )}
        {(offset > 0 || (history.length > PAGE_SIZE && offset < 100000)) && (
          <nav aria-label={t('directory.paging')} className={styles.pagination}>
            {offset > 0 && <Link className={buttonVariants({ variant: 'outline' })} href={href + '?offset=' + (offset - PAGE_SIZE)}>{t('directory.previous')}</Link>}
            {history.length > PAGE_SIZE && offset < 100000 && <Link className={buttonVariants({ variant: 'outline' })} href={href + '?offset=' + (offset + PAGE_SIZE)}>{t('directory.next')}</Link>}
          </nav>
        )}
      </section>
    </div>
  );
}
