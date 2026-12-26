import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { getActiveBusiness } from '@/lib/business';
import { managementGate } from '@/lib/workspace-guard';
import { apiFetch } from '@/lib/api-client';
import type { BranchDto, LoyaltyRewardDto, LoyaltyAccountWithCustomerDto } from '@echo-grid-feedback/shared-types';
import { Button, buttonVariants } from '@/components/ui';
import { LoyaltySubnav } from './loyalty-subnav';
import { LoyaltyAccountCard } from './loyalty-account-card';
import { startConversationAction } from '@/lib/actions/messaging';
import { canConfigureProgramme, getMyAccess } from '@/lib/permissions';
import { getCurrentUser } from '@/lib/platform';
import { isImpersonating } from '@/lib/session';
import { ActivationStatus } from '@/components/guidance/activation-status';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { BusinessActivation } from '@/components/guidance/business-activation';
import { guidanceScope } from '@/lib/guidance/scope';
import type { ProgrammesOverviewDto } from '@/lib/loyalty-programmes';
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

  // PERF-03: begin independent locale formatting and the first page of
  // business-scoped accounts concurrently, after the management gate. The
  // accounts API remains the authorization authority and still returns only
  // the first 20 accounts, not a complete customer count.
  const [format, t, accounts] = await Promise.all([
    getFormatter(),
    getTranslations('loyalty.staff'),
    apiFetch<LoyaltyAccountWithCustomerDto[]>(
      `/loyalty/accounts?limit=${PAGE_SIZE}`,
      { businessId: business.id },
    ),
  ]);

  // UGS-01B: the activation guide is optional and never makes an existing loyalty workspace unavailable. Its state is read from the backend here.
  let guide: React.ReactNode = null;
  if (canConfigureProgramme(await getMyAccess()) && !(await isImpersonating())) {
    try {
      const user = await getCurrentUser();
      const overview = await apiFetch<ProgrammesOverviewDto>('/loyalty/programmes', { businessId: business.id });
      if (user) {
        const active = overview.programmes.some((p) => p.status === 'active');
        const scope = await guidanceScope('business', user.id, business.id);
        const [rewards, branches] = active ? [[], []] : await Promise.all([
          apiFetch<LoyaltyRewardDto[]>('/loyalty/rewards', { businessId: business.id }),
          apiFetch<BranchDto[]>('/branches', { businessId: business.id }),
        ]);
        guide = (
          <>
            <ActivationStatus scope={scope} complete={active} />
            {/* Always mounted: it hides itself once a programme is active, but must survive the refresh that follows its own activation so the
                owner sees "Your loyalty programme is ready." (UGS-02). */}
            <BusinessActivation scope={scope} businessId={business.id} currency={business.defaultCurrency} overview={overview} rewards={rewards} branches={branches.filter((b) => b.status === 'active')} />
          </>
        );
      }
    } catch (error) { rethrowControlFlow(error); /* Existing workspace remains usable if the optional guide cannot load. */ }
  }

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <p data-business-eyebrow="" className={styles.eyebrow}>{business.name}</p>
        <h1 className="text-2xl font-semibold">{t('title')}</h1>
        <p className={styles.muted}>{t('accounts.description')}</p>
      </header>

      <LoyaltySubnav />
      {guide}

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
