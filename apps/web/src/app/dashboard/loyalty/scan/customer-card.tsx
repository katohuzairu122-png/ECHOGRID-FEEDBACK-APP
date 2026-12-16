'use client';

import { RedemptionScheduleNotice } from '@/components/loyalty-programmes/redemption-schedule-notice';
import { useEffect, useState } from 'react';
import { LoyaltyCardFace, type CardFaceImages } from '@/components/loyalty-card/loyalty-card-face';
import { DEFAULT_CARD_FACE } from '@/components/loyalty-card/default-card-face';
import { useFormatter, useTranslations } from 'next-intl';
import type { StaffCustomerCardDto } from '@/lib/actions/unified-qr';

/**
 * What the cashier sees right after scanning a member: the card at THIS business (name, points, tier, visits) and which of this
 * business's rewards the balance already covers. Read-only; redeeming still goes through the confirmed actions below it.
 */
export function CustomerCard({
  card,
  cashierPresentation = false,
  mediaScope,
}: {
  card: StaffCustomerCardDto;
  cashierPresentation?: boolean;
  mediaScope?: { token: string; businessId: string; branchId: string | null } | undefined;
}) {
  const t = useTranslations('loyalty.staff.serve.card');
  const format = useFormatter();
  const programme = useTranslations('loyalty.customer.businessDashboard.programme');
  // CASHIER-CX-02B: progress toward the nearest reward the balance does not yet cover.
  const next = card.rewards.filter((reward) => !reward.enoughPoints).sort((a, b) => a.pointsNeeded - b.pointsNeeded)[0];
  const images = useCashierCardImages(cashierPresentation ? card.imageSlots : undefined, mediaScope);
  if (cashierPresentation) {
    const face = card.design ?? { ...DEFAULT_CARD_FACE, programmeName: t('title') };
    return (
      <section aria-label={t('title')} data-testid="customer-card">
        <LoyaltyCardFace
          design={{ ...face, showQr: false }}
          images={images}
          state="in_progress"
          stamps={0}
          threshold={1}
          hideProgress
          labels={{ count: '', reward: '', state: '', poweredBy: programme('poweredBy') }}
          details={
            <div className="space-y-3">
              {card.businessName ? <p className="text-sm font-medium"><bdi>{card.businessName}</bdi></p> : null}
              <p className="break-words text-xl font-semibold"><bdi>{card.displayName}</bdi></p>
              <p><span className="font-semibold" data-testid="card-points">{format.number(card.points)}</span> {t('points')}{card.tier ? <> · <bdi>{card.tier.name}</bdi></> : null}</p>
              {next ? <p className="text-sm" data-testid="card-next-reward">{t('nextReward', { name: next.name, count: format.number(next.pointsNeeded) })}</p> : null}
              {card.redemptionAvailability ? <RedemptionScheduleNotice availability={card.redemptionAvailability} /> : null}
              <div>
                <h3 className="text-sm font-semibold">{t('rewardsTitle')}</h3>
                {card.rewards.length === 0 && !card.earnedRewards?.length ? (
                  <p className="text-sm">{t('noRewards')}</p>
                ) : (
                  <ul className="space-y-2 text-sm">
                    {card.rewards.map((reward) => (
                      <li key={reward.id} className="space-y-1" data-testid={`card-reward-${!reward.enoughPoints ? 'locked' : reward.redemptionAvailability?.open === false ? 'waiting' : 'ready'}`}>
                        <div className="flex flex-wrap justify-between gap-x-3">
                          <bdi>{reward.name}</bdi>
                          {!reward.enoughPoints ? <span>{t('needMore', { count: format.number(reward.pointsNeeded) })}</span>
                            : reward.redemptionAvailability?.open !== false ? <span>{t('ready')}</span> : null}
                        </div>
                        {reward.enoughPoints && reward.redemptionAvailability?.mode === 'scheduled' ? <RedemptionScheduleNotice availability={reward.redemptionAvailability} /> : null}
                      </li>
                    ))}
                    {card.earnedRewards?.map((reward) => (
                      <li key={reward.id} className="space-y-1" data-testid={reward.redemptionAvailability?.open === false ? 'card-earned-waiting' : 'card-earned-ready'}>
                        <div className="flex flex-wrap justify-between gap-x-3">
                          <bdi>{reward.name}</bdi>
                          {reward.redemptionAvailability?.open !== false ? <span>{t('ready')}</span> : null}
                        </div>
                        {reward.redemptionAvailability?.mode === 'scheduled' ? <RedemptionScheduleNotice availability={reward.redemptionAvailability} expiry={reward.expiresAt} /> : null}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          }
        />
      </section>
    );
  }
  return (
    <section aria-label={t('title')} className="space-y-4 rounded-xl border bg-white p-5" data-testid="customer-card">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">{t('title')}</p>
          <p className="truncate text-lg font-semibold text-neutral-900"><bdi>{card.displayName}</bdi></p>
        </div>
        {card.tier ? (
          <span className="shrink-0 rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-800">{card.tier.name}</span>
        ) : null}
      </div>
      <div className="grid grid-cols-2 gap-3 text-center">
        <div className="rounded-lg bg-neutral-50 p-3">
          <p className="text-2xl font-bold text-neutral-900" data-testid="card-points">{format.number(card.points)}</p>
          <p className="text-xs text-neutral-500">{t('points')}</p>
        </div>
        <div className="rounded-lg bg-neutral-50 p-3">
          <p className="text-2xl font-bold text-neutral-900">{format.number(card.visitCount)}</p>
          <p className="text-xs text-neutral-500">{t('visits')}</p>
        </div>
      </div>
      {card.lastVisitAt ? (
        <p className="text-xs text-neutral-500">
          {t('lastVisit', { date: format.dateTime(new Date(card.lastVisitAt), { dateStyle: 'medium' }) })}
        </p>
      ) : null}
      <div>
        <h3 className="text-sm font-semibold text-neutral-900">{t('rewardsTitle')}</h3>
        {card.rewards.length === 0 ? (
          <p className="mt-1 text-sm text-neutral-600">{t('noRewards')}</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {card.rewards.map((reward) => (
              <li
                key={reward.id}
                className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2"
                data-testid={`card-reward-${reward.enoughPoints ? 'ready' : 'locked'}`}
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-neutral-900"><bdi>{reward.name}</bdi></p>
                  <p className="text-xs text-neutral-500">{t('cost', { count: format.number(reward.pointsCost) })}</p>
                </div>
                <span
                  className={
                    reward.enoughPoints
                      ? 'shrink-0 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800'
                      : 'shrink-0 rounded-full bg-neutral-100 px-2.5 py-1 text-xs font-medium text-neutral-600'
                  }
                >
                  {reward.enoughPoints ? t('ready') : t('needMore', { count: format.number(reward.pointsNeeded) })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function useCashierCardImages(
  slots: StaffCustomerCardDto['imageSlots'],
  scope: { token: string; businessId: string; branchId: string | null } | undefined,
): CardFaceImages | undefined {
  const [loaded, setLoaded] = useState<{ key: string; images: CardFaceImages }>();
  const token = scope?.token;
  const businessId = scope?.businessId;
  const branchId = scope?.branchId ?? null;
  const requested = (['logo', 'background', 'product'] as const).filter((slot) => slots?.includes(slot)).join(',');
  const key = JSON.stringify([requested, token, businessId, branchId]);
  useEffect(() => {
    if (!token || !businessId || !requested) return;
    const controller = new AbortController();
    const urls: string[] = [];
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    void Promise.all((['logo', 'background', 'product'] as const).filter((slot) => requested.split(',').includes(slot)).map(async (slot) => {
      try {
        const response = await fetch(`/cashier/card-media/${slot}`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin', redirect: 'manual', cache: 'no-store', signal: controller.signal,
          body: JSON.stringify({ customerQrToken: token, businessId, branchId }),
        });
        if (response.type === 'opaqueredirect' || !response.ok) return null;
        const image = await response.blob();
        if (controller.signal.aborted || !['image/png', 'image/jpeg', 'image/webp'].includes(image.type)) return null;
        const url = URL.createObjectURL(image);
        urls.push(url);
        return [slot, url] as const;
      } catch {
        return null; // A missing image never blocks the authorized cashier checkout.
      }
    })).then((entries) => {
      window.clearTimeout(timeout);
      if (!controller.signal.aborted) setLoaded({ key, images: Object.fromEntries(entries.filter((entry) => entry !== null)) });
    });
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [requested, token, businessId, branchId, key]);
  return loaded?.key === key ? loaded.images : undefined;
}

/** Shown instead of the card when the scanned customer has no active membership at this business. */
export function NotAMemberNotice() {
  const t = useTranslations('loyalty.staff.serve.card');
  return (
    <section className="space-y-1 rounded-xl border border-amber-200 bg-amber-50 text-amber-900 p-5" data-testid="not-a-member">
      <p className="font-semibold text-amber-900">{t('notMemberTitle')}</p>
      <p className="text-sm text-amber-900">{t('notMemberBody')}</p>
    </section>
  );
}
