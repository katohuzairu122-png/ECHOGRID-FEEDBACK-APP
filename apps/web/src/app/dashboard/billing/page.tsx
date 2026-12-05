import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTranslations, getFormatter } from 'next-intl/server';
import type {
  BusinessSubscriptionWithPlanDto,
  EntitlementViewDto,
  SubscriptionPlanDto,
} from '@echo-grid-feedback/shared-types';
import { getActiveBusiness } from '@/lib/business';
import { apiFetch } from '@/lib/api-client';
import { PlanCard, PlanTitle } from './plan-card';
import { ManageBillingButton } from './manage-billing-button';
import { PlanFeaturesPanel } from '@/components/billing/plan-features-panel';
import { CustomerCapacityCard } from '@/components/billing/customer-capacity-card';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';
import type { BadgeProps } from '@/components/ui';

const STATUS_BADGE_VARIANT: Record<
  BusinessSubscriptionWithPlanDto['status'],
  NonNullable<BadgeProps['variant']>
> = {
  trialing: 'accent',
  active: 'success',
  past_due: 'warning',
  incomplete: 'warning',
  canceled: 'neutral',
  incomplete_expired: 'danger',
  unpaid: 'danger',
};

export default async function BillingPage() {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');

  const [t, plansT, format, subscription, plans, entitlements] = await Promise.all([
    getTranslations('dashboard.billing'),
    getTranslations('dashboard.billing.plans'),
    getFormatter(),
    apiFetch<BusinessSubscriptionWithPlanDto | null>('/billing/subscription', {
      businessId: business.id,
    }),
    apiFetch<SubscriptionPlanDto[]>('/billing/plans', { businessId: business.id }),
    // ENT-UX-01 / CAP-UX-01: presentation only. A failure here must never break billing, so the panels are simply omitted.
    apiFetch<EntitlementViewDto>('/billing/entitlements', { businessId: business.id }).catch(() => null),
  ]);

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-2xl font-semibold text-neutral-900">{t('title')}</h1>
        <p className="text-sm text-neutral-500">
          {business.name} · {t('subtitle')}
        </p>
      </div>

      {subscription && (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>
                <PlanTitle plan={subscription.plan} />
              </CardTitle>
              <Badge variant={STATUS_BADGE_VARIANT[subscription.status]}>
                {t(`status.${subscription.status}`)}
              </Badge>
            </div>
            <CardDescription>
              {subscription.status === 'trialing' && subscription.trialEndsAt
                ? t('trialEndsOn', {
                    date: format.dateTime(new Date(subscription.trialEndsAt), 'short'),
                  })
                : subscription.cancelAtPeriodEnd && subscription.currentPeriodEnd
                  ? t('cancelsOn', {
                      date: format.dateTime(new Date(subscription.currentPeriodEnd), 'short'),
                    })
                  : subscription.currentPeriodEnd
                    ? t('renewsOn', {
                        date: format.dateTime(new Date(subscription.currentPeriodEnd), 'short'),
                      })
                    : null}
            </CardDescription>
          </CardHeader>
          {subscription.hasPaymentAccount && (
            <CardContent>
              <ManageBillingButton />
            </CardContent>
          )}
          <CardContent className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-neutral-600">
            {/* BILL-D01: plan allowances are the existing display values; feedback-response metering is no longer shown. */}
            <span className="font-medium text-neutral-800">{t('planAllowances')}:</span>
            <span>
              {subscription.plan.maxBranches === null
                ? plansT('unlimitedBranches')
                : plansT('limitedBranches', { count: subscription.plan.maxBranches })}
            </span>
            <span>
              {subscription.plan.maxUsers === null
                ? plansT('unlimitedUsers')
                : plansT('limitedUsers', { count: subscription.plan.maxUsers })}
            </span>
          </CardContent>
        </Card>
      )}

      {entitlements && <CustomerCapacityCard capacity={entitlements.capacity} />}
      {entitlements && <PlanFeaturesPanel view={entitlements} />}

      {/* COM-ACQ-02: commercial activity is shown only from authoritative data. No acquisition-spend or credit API exists yet,
          so this card states that plainly rather than presenting invented or relabelled figures. */}
      <Card>
        <CardHeader>
          <CardTitle>{t('activity.title')}</CardTitle>
          <CardDescription>{t('activity.description')}</CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-neutral-600">{t('activity.body')}</CardContent>
      </Card>

      <div id="plans" className="flex scroll-mt-4 flex-col gap-4">
        <div>
          <h2 className="text-lg font-semibold text-neutral-900">{t('plansTitle')}</h2>
          <p className="text-sm text-neutral-500">{t('plansDescription')}</p>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {plans.map((plan) => (
            <PlanCard key={plan.id} plan={plan} isCurrent={subscription?.planId === plan.id} />
          ))}
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t('partner.linkTitle')}</CardTitle>
          <CardDescription>{t('partner.linkDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          <Link
            href="/dashboard/billing/partner-terms"
            className="text-sm font-medium text-brand-700 underline"
          >
            {t('partner.linkCta')}
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
