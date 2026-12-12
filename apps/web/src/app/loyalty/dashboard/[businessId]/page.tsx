import { RedemptionScheduleNotice } from '@/components/loyalty-programmes/redemption-schedule-notice';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { getFormatter, getTranslations } from 'next-intl/server';
import type {
  CustomerMembershipDto,
  LoyaltyAccountDto,
  LoyaltyTransactionDto,
  LoyaltyRewardDto,
  LoyaltyTierDto,
  BusinessPublicDto,
  CustomerProgrammeCardDto,
  ConversationWithBusinessDto,
} from '@echo-grid-feedback/shared-types';
import { customerApiFetch } from '@/lib/customer-api-client';
import { publicApiFetch } from '@/lib/public-api-client';
import { ApiError } from '@/lib/api-client';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { Badge, Card, CardContent, CardHeader, CardTitle, Progress } from '@/components/ui';
import { LeaveMembership } from './leave-membership';
import { RewardCard } from './reward-card';
import { PointsProgrammeCard } from '@/components/loyalty-programme-card/points-programme-card';
import { CustomerProgrammeCard, programmeImages } from '@/components/loyalty-programme-card/customer-programme-card';

interface LoyaltyAccountSummary {
  account: LoyaltyAccountDto;
  recentTransactions: LoyaltyTransactionDto[];
}

interface LoyaltyBusinessPageProps {
  params: Promise<{ businessId: string }>;
}

export default async function LoyaltyBusinessPage({ params }: LoyaltyBusinessPageProps) {
  const { businessId } = await params;

  let summary: LoyaltyAccountSummary;
  try {
    summary = await customerApiFetch<LoyaltyAccountSummary>(`/loyalty/me/accounts/${businessId}`);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound();
    throw err;
  }

  const [business, rewards, tiers, unreadMessageCount, membership, programmeCard] = await Promise.all([
    publicApiFetch<BusinessPublicDto>(`/businesses/${businessId}/public`),
    customerApiFetch<LoyaltyRewardDto[]>(`/loyalty/me/rewards/${businessId}`),
    customerApiFetch<LoyaltyTierDto[]>(`/loyalty/me/tiers/${businessId}`),
    // 404s if staff hasn't started a conversation yet -- that's a normal
    // state here (see messages/page.tsx's own comment), not an error, so it
    // just means no badge rather than propagating.
    customerApiFetch<ConversationWithBusinessDto>(`/messaging/me/conversations/${businessId}`)
      .then((c) => c.unreadCount)
      .catch(() => 0),
    // Whether the customer is still a member decides if rewards can be redeemed and if Leave is
    // offered. A failure here must not break the page (the API still refuses anything the customer
    // is not entitled to), but a session redirect raised by customerApiFetch must still go through.
    customerApiFetch<CustomerMembershipDto>(`/customer-memberships/${businessId}`).catch((err: unknown) => {
      rethrowControlFlow(err);
      return null;
    }),
    // LPC-07: the programme card is extra detail. An API that predates it, or any failure, must never break the page.
    customerApiFetch<CustomerProgrammeCardDto>(`/loyalty/me/accounts/${businessId}/programme`).catch((err: unknown) => {
      rethrowControlFlow(err);
      return null;
    }),
  ]);

  // i18n & Multi-Currency Block 3 -- reads from the [businessId] layout's
  // own NextIntlClientProvider (Block 2), i.e. THIS business's locale, not
  // the staff-resolved request default.
  const format = await getFormatter();
  // i18n & Multi-Currency Block 6 -- same provider, so this is also the
  // business's own locale, not the staff-resolved default.
  const t = await getTranslations('loyalty.customer.businessDashboard');

  const { account, recentTransactions } = summary;
  // Unknown (null) keeps the previous behaviour; only a membership known not to be active hides rewards.
  const membershipStatus = membership?.status;
  const canRedeem = membershipStatus === undefined || membershipStatus === 'active';
  const sortedTiers = [...tiers].sort((a, b) => a.minPoints - b.minPoints);
  const currentTier = sortedTiers.filter((tier) => tier.minPoints <= account.points).at(-1);
  const nextTier = sortedTiers.find((tier) => tier.minPoints > account.points);
  const progress = nextTier
    ? ((account.points - (currentTier?.minPoints ?? 0)) /
        (nextTier.minPoints - (currentTier?.minPoints ?? 0))) *
      100
    : 100;

  const pointsProgramme = programmeCard?.programme?.view.kind === 'points';

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-4">
        {/* A full page load: the wallet page hosts the camera scanner, whose permission policy is fixed when the document loads (lib/camera-routes.ts). */}
        <a
          href="/loyalty/dashboard/loyalties"
          className="text-sm font-medium text-brand-700 hover:underline"
        >
          {t('backToWallet')}
        </a>
        <div className="flex items-center gap-4">
          <Link
            href={`/loyalty/dashboard/${businessId}/messages`}
            className="flex items-center gap-1.5 text-sm font-medium text-brand-700 hover:underline"
          >
            {t('messages')}
            {unreadMessageCount > 0 && <Badge variant="accent">{unreadMessageCount}</Badge>}
          </Link>
          <Link
            href={`/loyalty/dashboard/${businessId}/notifications`}
            className="text-sm font-medium text-brand-700 hover:underline"
          >
            {t('notificationPreferences')}
          </Link>
        </div>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle>{business.name}</CardTitle>
            {currentTier && <Badge variant="brand">{currentTier.name}</Badge>}
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {pointsProgramme ? null : <p className="text-4xl font-semibold text-brand-700">{t('points', { points: account.points })}</p>}
          {sortedTiers.length > 0 && (
            <Progress
              value={progress}
              label={
                nextTier
                  ? t('progressToNextTier', {
                      remaining: nextTier.minPoints - account.points,
                      tierName: nextTier.name,
                    })
                  : t('topTierReached')
              }
            />
          )}
        </CardContent>
      </Card>

      {programmeCard?.redemptionAvailability ? <RedemptionScheduleNotice availability={programmeCard.redemptionAvailability} /> : null}
      {pointsProgramme && programmeCard ? (
        <PointsProgrammeCard
          design={programmeCard.design}
          images={programmeImages(programmeCard, businessId)}
          points={account.points}
          rewards={rewards}
          rewardWaiting={programmeCard.earnedRewards.length > 0}
          redeemedBefore={recentTransactions.some((tx) => tx.type === 'redemption')}
        />
      ) : null}

      {programmeCard ? <CustomerProgrammeCard card={programmeCard} businessId={businessId} /> : null}

      {!canRedeem && (
        <Card>
          <CardContent className="py-4">
            <p role="status" className="text-sm text-neutral-700">
              {membershipStatus === 'left' ? t('membership.leftNotice') : t('membership.inactiveNotice')}
            </p>
          </CardContent>
        </Card>
      )}

      {canRedeem && rewards.length > 0 && (
        <div className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold text-neutral-900">{t('rewardsHeading')}</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {rewards.map((reward) => (
              <div key={reward.id} id={`loyalty-reward-${encodeURIComponent(reward.id)}`} className="scroll-mt-4">
                <RewardCard reward={reward} businessId={businessId} currentPoints={account.points} />
              </div>
            ))}
          </div>
        </div>
      )}

      {recentTransactions.length > 0 && (
        <div className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold text-neutral-900">{t('recentActivityHeading')}</h2>
          <Card>
            <CardContent className="flex flex-col divide-y divide-neutral-100 py-0">
              {recentTransactions.map((tx) => (
                <div key={tx.id} className="flex items-center justify-between py-3">
                  <div>
                    <p className="text-sm font-medium capitalize text-neutral-900">
                      {tx.type.replace('_', ' ')}
                    </p>
                    <p className="text-xs text-neutral-500">
                      {format.dateTime(new Date(tx.createdAt), 'short')}
                    </p>
                  </div>
                  <p className={tx.points >= 0 ? 'text-sm font-medium text-success' : 'text-sm font-medium text-danger'}>
                    {t('points', { points: `${tx.points >= 0 ? '+' : ''}${tx.points}` })}
                  </p>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      {membershipStatus === 'active' && (
        <LeaveMembership businessId={businessId} businessName={business.name} />
      )}
    </div>
  );
}
