import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { getActiveBusiness } from '@/lib/business';
import { managementGate } from '@/lib/workspace-guard';
import { apiFetch } from '@/lib/api-client';
import type { LoyaltyAccountWithCustomerDto } from '@echo-grid-feedback/shared-types';
import { Button, buttonVariants } from '@/components/ui';
import { LoyaltySubnav } from './loyalty-subnav';
import { GuidedActivation } from '@/components/guidance/guided-activation';
import { deriveBusinessActivation } from '@/lib/guidance/activation';
import { canConfigureProgramme, getMyAccess } from '@/lib/permissions';
import type { LoyaltyRewardDto, BranchDto } from '@echo-grid-feedback/shared-types';
import type { ProgrammesOverviewDto } from '@/lib/loyalty-programmes';
import { LoyaltyAccountCard } from './loyalty-account-card';
import { startConversationAction } from '@/lib/actions/messaging';
import styles from './loyalty-visual.module.css';

/** Staff landing page for Loyalty; the first 20 authorized business accounts
 * are a preview, NOT a total customer count. Preserve API membership scope,
 * original account actions, no unsupported paging. */
const PAGE_SIZE = 20;

export default async function LoyaltyDashboardPage() {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const blocked = await managementGate();
  if (blocked) return blocked;

  const format = await getFormatter();
  const t = await getTranslations('loyalty.staff');

  const accounts = await apiFetch<LoyaltyAccountWithCustomerDto[]>(
    `/loyalty/accounts?limit=${PAGE_SIZE}`,
    { businessId: business.id },
  );

  // UGS-01B: the guided activation is offered only to staff who may configure the programme, and its steps come from backend state. A failed read
  // shows no wizard rather than a wrong one.
  const wizard = canConfigureProgramme(await getMyAccess())
    ? await Promise.all([
        apiFetch<ProgrammesOverviewDto>('/loyalty/programmes', { businessId: business.id }),
        apiFetch<LoyaltyRewardDto[]>('/loyalty/rewards', { businessId: business.id }),
        apiFetch<BranchDto[]>('/branches', { businessId: business.id }),
      ]).then(([overview, rewards, branches]) => deriveBusinessActivation({ programmes: overview.programmes, rewards, branchCount: branches.length })).catch(() => null)
    : null;
  const guided = await getTranslations('guidance.businessWizard');

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <p data-business-eyebrow="" className={styles.eyebrow}>{business.name}</p>
        <h1 className="text-2xl font-semibold">{t('title')}</h1>
        <p className={styles.muted}>{t('accounts.description')}</p>
      </header>

      <LoyaltySubnav />

      {wizard ? (
        <GuidedActivation kind="business" steps={wizard.steps} complete={wizard.complete}
          completionActions={[
            { href: '/dashboard/branches', label: guided('completeQr') },
            { href: '/dashboard/loyalty/scan', label: guided('completeServe') },
            { href: '/dashboard/loyalty', label: guided('completeWorkspace') },
          ]} />
      ) : null}

      {accounts.length === 0 ? (
        <section className={styles.empty}>
          <h2>{t('accounts.emptyTitle')}</h2>
          <p>{t('accounts.emptyDescription')}</p>
        </section>
      ) : (
        <section aria-label={t('accounts.sectionLabel')}>
          <div className={styles.listHeading}>
            <p className={styles.count}>{t('accounts.shownOnPage', { count: accounts.length })}</p>
          </div>
          <ul className={styles.accounts}>
            {accounts.map((account) => {
              const customer = account.customer.fullName ?? account.customer.phone;
              return (
                <li key={account.id}>
                  <LoyaltyAccountCard
                    customer={customer}
                    visitLabel={t('accounts.visits', { count: account.visitCount })}
                    lastVisitAt={account.lastVisitAt}
                    lastVisitLabel={
                      account.lastVisitAt
                        ? t('accounts.lastVisit', {
                            date: format.dateTime(new Date(account.lastVisitAt), 'short'),
                          })
                        : t('accounts.noVisits')
                    }
                    points={format.number(account.points)}
                    pointsLabel={t('accounts.pointsLabel')}
                    suspended={account.status !== 'active'}
                    suspendedLabel={t('accounts.suspended')}
                    actions={
                      <>
                        <form action={startConversationAction.bind(null, account.customer.id)}>
                          <Button type="submit" variant="outline" size="sm">
                            {t('accounts.message')}
                          </Button>
                        </form>
                        <Link className={buttonVariants({ variant: 'outline', size: 'sm' })} href={`/dashboard/loyalty/accounts/${encodeURIComponent(account.id)}`}>
                          {t('accountDialog.manageTrigger')}
                        </Link>
                      </>
                    }
                  />
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
