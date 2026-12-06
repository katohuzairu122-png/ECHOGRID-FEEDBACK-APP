import { useTranslations } from 'next-intl';
import { pointsCardState, pointsTarget, type CardFaceDesign, type LoyaltyRewardDto } from '@echo-grid-feedback/shared-types';
import { LoyaltyCardFace } from '@/components/loyalty-card/loyalty-card-face';
import { CardQrAction } from '@/components/loyalty-card/card-qr-action';
import { DEFAULT_CARD_FACE } from '@/components/loyalty-card/default-card-face';

/**
 * OD-37 (LP-02 Fixed points per purchase, LP-03 Spend and earn): the customer's points card on the shared card face. Everything shown (balance, next reward, state)
 * is DERIVED from authoritative data passed in; the card carries no editing control and the customer cannot change progress or rules. Appearance is the
 * business's published design, separate from the programme rules.
 */
export function PointsProgrammeCard({ design, points, rewards, rewardWaiting, redeemedBefore, images, walletAvailability }: {
  design: CardFaceDesign | null | undefined;
  points: number;
  rewards: Pick<LoyaltyRewardDto, 'name' | 'pointsCost' | 'status'>[];
  rewardWaiting: boolean;
  redeemedBefore: boolean;
  /** Passed by the wallet when full eligibility was evaluated, not just affordability. */
  walletAvailability?: boolean;
  images?: { logo?: string | undefined; background?: string | undefined; product?: string | undefined } | undefined;
}) {
  const t = useTranslations('loyalty.customer.businessDashboard.programme');
  const next = pointsTarget(rewards, points);
  const state = pointsCardState({ points, cheapest: walletAvailability === undefined ? next?.cheapest ?? null : null, rewardWaiting: walletAvailability ?? rewardWaiting, redeemedBefore });
  const face = design ?? { ...DEFAULT_CARD_FACE, progressStyle: 'progress_bar' as const, programmeName: t('title') };
  const target = next?.target ?? Math.max(points, 1);
  return (
    <LoyaltyCardFace
      design={face}
      images={images}
      qrAction={<CardQrAction />}
      state={state}
      hideProgress={walletAvailability !== undefined && !next}
      stamps={points}
      threshold={target}
      figure={t('points.figure', { points })}
      labels={{
        count: next ? t('points.count', { points: Math.min(points, target), target }) : t('points.figure', { points }),
        reward: next && (walletAvailability === undefined || points < target)
          ? t(points >= target ? 'points.rewardAll' : 'points.reward', { reward: next.name })
          : '',
        state: t(`points.state.${state}`),
        poweredBy: t('poweredBy'),
      }}
    />
  );
}
