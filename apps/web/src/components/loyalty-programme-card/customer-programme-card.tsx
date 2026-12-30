import { useFormatter, useTranslations } from 'next-intl';
import { milestoneCardState, missionsCardState, offpeakCardState, stampCardState, streakCardState, type CustomerProgrammeCardDto, type ProgrammeCardView, type StampCardState } from '@echo-grid-feedback/shared-types';
import { LoyaltyCardFace } from '@/components/loyalty-card/loyalty-card-face';
import { DEFAULT_CARD_FACE } from '@/components/loyalty-card/default-card-face';
import { CardQrAction } from '@/components/loyalty-card/card-qr-action';
import { Card, CardContent, CardHeader, CardTitle, Progress } from '@/components/ui';

/** URLs of the published design's images for this customer's card (same-origin proxy), only for slots the API says are ready. */
export function programmeImages(card: Pick<CustomerProgrammeCardDto, 'imageSlots'>, businessId: string | undefined) {
  if (!businessId || !card.imageSlots?.length) return undefined;
  const url = (slot: NonNullable<CustomerProgrammeCardDto['imageSlots']>[number]) => (card.imageSlots!.includes(slot) ? `/loyalty/dashboard/${businessId}/programme-media/${slot}` : undefined);
  return { logo: url('logo'), background: url('background'), product: url('product'), earnedStamp: url('earned_stamp'), unearnedStamp: url('unearned_stamp') };
}

const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

/**
 * LPC-07: the customer's card for the business's active programme: their own progress and the programme's public terms, plus rewards they have
 * earned and not yet received. Presentational: all data comes from GET /loyalty/me/accounts/:businessId/programme.
 */
export function CustomerProgrammeCard({ card, businessId, wallet, hideQr, programmeName }: {
  card: CustomerProgrammeCardDto;
  businessId?: string | undefined;
  /** Wallet cards use explicit available records and never infer handover from a completed cycle. */
  wallet?: boolean;
  hideQr?: boolean;
  /** The programme's own name, used on the card face when the business has no published design (wallet cards never say "Your rewards programme"). */
  programmeName?: string | undefined;
}) {
  const images = programmeImages(card, businessId);
  // Identity QR for the customer's own card; never a credential in markup, never a reward trigger.
  const qrAction = hideQr ? undefined : <CardQrAction />;
  const summarizeState = (state: StampCardState): StampCardState =>
    wallet && (state === 'redeemed' || (state === 'reward_ready' && card.earnedRewards.length === 0))
      ? 'in_progress' : state;
  const currency = card.currency;
  const t = useTranslations('loyalty.customer.businessDashboard.programme');
  const format = useFormatter();
  const date = (iso: string) => format.dateTime(new Date(iso), { dateStyle: 'medium' });
  const programme = card.programme;
  const name = (id: string) => programme?.rewardNames[id] ?? t('aReward');
  const view = programme?.view;
  const body = view ? renderView(view) : null;
  if (!body && card.earnedRewards.length === 0) return null;

  function renderView(v: ProgrammeCardView) {
    switch (v.kind) {
      case 'points':
        return null; // the points balance and tier progress above already are this programme's card
      case 'stamps': {
        const state = summarizeState(stampCardState(v, card.earnedRewards.length > 0));
        return (
          <>
            <LoyaltyCardFace
              images={images}
              qrAction={qrAction}
              design={card.design ?? { ...DEFAULT_CARD_FACE, programmeName: programmeName ?? t('title') }}
              state={state}
              stamps={v.stamps}
              threshold={v.threshold}
              labels={{ count: v.expired ? t('stamps.expired') : t('stamps.count', { stamps: v.stamps, threshold: v.threshold }), reward: t('stamps.reward', { reward: name(v.rewardId) }), state: wallet && state === 'new' ? '' : t(`stamps.state.${state}`), poweredBy: t('poweredBy') }}
            />
            {v.expiresAt ? <p className="text-xs text-neutral-500">{t('stamps.expires', { date: date(v.expiresAt) })}</p> : null}
            {v.completedCards > 0 ? <p className="text-xs text-neutral-500">{t('stamps.completed', { count: v.completedCards })}</p> : null}
          </>
        );
      }
      case 'milestones': {
        const waiting = card.earnedRewards.length > 0;
        const state = summarizeState(milestoneCardState(v, waiting));
        const earned = v.ladder.filter((m) => m.achieved).length;
        const nextStep = v.ladder.find((m) => !m.achieved);
        return (
          <>
            <LoyaltyCardFace
              images={images}
              qrAction={qrAction}
              design={card.design ?? { ...DEFAULT_CARD_FACE, progressStyle: 'progress_bar', programmeName: programmeName ?? t('title') }}
              state={state}
              stamps={earned}
              threshold={Math.max(1, v.ladder.length)}
              figure={t(`milestones.current.${v.metric}`, { value: v.current, currency })}
              labels={{ count: t('milestones.count', { earned, total: v.ladder.length }), reward: nextStep ? t('milestones.next', { reward: name(nextStep.rewardId) }) : '', state: t(`milestones.state.${state}`), poweredBy: t('poweredBy') }}
            />
            <ul className="space-y-1 text-sm">
              {v.ladder.map((m) => (
                <li key={m.threshold} className="flex items-center justify-between gap-3">
                  <span>{t(`milestones.step.${v.metric}`, { value: m.threshold, currency, reward: name(m.rewardId) })}</span>
                  <span className={m.achieved ? 'text-emerald-700' : 'text-neutral-500'}>{m.achieved ? t('milestones.achieved') : t('milestones.locked')}</span>
                </li>
              ))}
            </ul>
          </>
        );
      }
      case 'streak': {
        const state = summarizeState(streakCardState(v, card.earnedRewards.length > 0));
        return (
          <>
            <LoyaltyCardFace
              images={images}
              qrAction={qrAction}
              design={card.design ?? { ...DEFAULT_CARD_FACE, programmeName: programmeName ?? t('title') }}
              state={state}
              stamps={v.streak}
              threshold={v.required}
              labels={{ count: t(`streak.progress.${v.period}`, { streak: v.streak, required: v.required }), reward: t('streak.reward', { reward: name(v.rewardId) }), state: t(`streak.state.${state}`), poweredBy: t('poweredBy') }}
            />
            {v.gracePeriods > 0 ? <p className="text-xs text-neutral-500">{t(`streak.grace.${v.period}`, { count: v.gracePeriods })}</p> : null}
          </>
        );
      }
      case 'missions': {
        const state = summarizeState(missionsCardState(v, card.earnedRewards.length > 0));
        const completed = v.missions.filter((m) => m.status === 'completed').length;
        return (
          <>
            <LoyaltyCardFace
              images={images}
              qrAction={qrAction}
              design={card.design ?? { ...DEFAULT_CARD_FACE, progressStyle: 'progress_bar', programmeName: programmeName ?? t('title') }}
              state={state}
              stamps={completed}
              threshold={Math.max(1, v.missions.length)}
              labels={{ count: t('missions.count', { completed, total: v.missions.length }), reward: '', state: t(`missions.state.${state}`), poweredBy: t('poweredBy') }}
            />
            <ul className="space-y-3">
              {v.missions.map((m) => (
                <li key={m.key} className="space-y-1">
                  <Progress value={m.fraction * 100} label={t(`missions.objective.${m.objective}`, { current: m.current, target: m.target, currency })} />
                  <p className="text-xs text-neutral-600">
                    {t('missions.reward', { reward: name(m.rewardId) })} · {t(`missions.status.${m.status}`)}
                    {m.endsAt ? ` · ${t('missions.ends', { date: date(m.endsAt) })}` : ''}
                  </p>
                </li>
              ))}
            </ul>
          </>
        );
      }
      case 'offpeak': {
        const state = offpeakCardState(card.earnedRewards.length > 0);
        return (
          <>
            <LoyaltyCardFace
              images={images}
              qrAction={qrAction}
              design={card.design ?? { ...DEFAULT_CARD_FACE, progressStyle: 'progress_bar', programmeName: programmeName ?? t('title') }}
              state={state}
              stamps={0}
              threshold={1}
              hideProgress
              figure={t('offpeak.headline')}
              labels={{ count: t('offpeak.intro'), reward: '', state: t(`offpeak.state.${state}`), poweredBy: t('poweredBy') }}
            />
            <ul className="space-y-1 text-sm">
              {v.windows.map((w, i) => (
                <li key={i}>
                  {w.days.map((d) => t(`days.${DAY_KEYS[d % 7]!}`)).join(', ')} · {w.start}–{w.end} ·{' '}
                  {w.multiplier ? t('offpeak.multiplier', { value: w.multiplier }) : t('offpeak.bonus', { points: w.bonusPoints ?? 0 })}
                </li>
              ))}
            </ul>
            {v.effectiveUntil ? <p className="text-xs text-neutral-500">{t('offpeak.until', { date: date(v.effectiveUntil) })}</p> : null}
          </>
        );
      }
    }
  }

  const extra = (
    <>
      {body}
        {card.earnedRewards.length > 0 ? (
          <div data-testid="earned-waiting" className="space-y-1 rounded-lg bg-emerald-50 p-3">
            <p className="text-sm font-semibold text-emerald-900">{t('earned.title')}</p>
            <p className="text-xs text-emerald-900">{t('earned.hint')}</p>
            <ul className="text-sm text-emerald-900">
              {card.earnedRewards.map((r, i) => (
                <li key={i}>
                  {r.rewardName}
                  {r.expiresAt ? ` · ${t('earned.expires', { date: date(r.expiresAt) })}` : ''}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
    </>
  );
  if (wallet) return <div data-testid="programme-card" className="flex flex-col gap-3">{extra}</div>;
  return (
    <Card data-testid="programme-card">
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">{extra}</CardContent>
    </Card>
  );
}
