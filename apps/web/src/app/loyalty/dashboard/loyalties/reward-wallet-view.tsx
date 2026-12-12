import { RedemptionScheduleNotice } from '@/components/loyalty-programmes/redemption-schedule-notice';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import {
  formatMoney, parseMoney, type CustomerRewardWalletDto, type ProgrammeCardView, type RewardWalletBusiness,
  type RewardWalletOffer, type RewardWalletPlaces, type RewardWalletRecord,
} from '@echo-grid-feedback/shared-types';
import { Badge, Card, CardContent, CardHeader, CardTitle, Progress } from '@/components/ui';
import { CustomerProgrammeCard, programmeImages } from '@/components/loyalty-programme-card/customer-programme-card';
import { PointsProgrammeCard } from '@/components/loyalty-programme-card/points-programme-card';
import { CardQrAction } from '@/components/loyalty-card/card-qr-action';
import { HoursList } from '@/components/public-profile/hours-list';
import { publicMediaUrl } from '@/lib/public-media';
import { ScanBusinessCard } from '../scan-business-card';

const PAGE = '/loyalty/dashboard/loyalties';
const PAGE_SIZE = 12;
const TABS = ['all', 'ready', 'progress', 'coupons', 'history'] as const;
type Tab = typeof TABS[number];
export function walletTab(value: unknown): Tab {
  return TABS.find((tab) => tab === value) ?? 'all';
}

export function walletHref(tab: Tab, offset = 0) {
  const query = new URLSearchParams();
  if (tab !== 'all') query.set('filter', tab);
  if (offset > 0) query.set('offset', String(offset));
  return query.size ? `${PAGE}?${query}` : PAGE;
}

const history = (r: RewardWalletRecord) => r.state === 'redeemed' || r.state === 'reversed' || r.state === 'expired' || r.state === 'cancelled';
const ready = (entry: RewardWalletBusiness) => entry.offers.some((r) => r.state === 'ready') || entry.records.some((r) => r.canVisit);
const progress = (entry: RewardWalletBusiness) => {
  const view = entry.programme?.programme?.view;
  return entry.canRedeem && (view?.kind === 'stamps' || view?.kind === 'milestones' || view?.kind === 'streak'
    || view?.kind === 'missions' || entry.tiers?.next != null
    || entry.offers.some((r) => r.state === 'locked' && r.pointsCost !== null && entry.points < r.pointsCost));
};
export function walletMatches(entry: RewardWalletBusiness, tab: Tab) {
  switch (tab) {
    case 'all': return true;
    case 'ready': return ready(entry);
    case 'progress': return progress(entry);
    case 'coupons': return entry.records.some((r) => r.source !== 'points');
    case 'history': return entry.records.some(history);
  }
}

type ProgressRow = { current: string; target: string; remaining: string; fraction: number };
function remaining(current: string, target: string, currency: string | null): string {
  if (currency === null) return String(Math.max(0, Number(target) - Number(current)));
  // Spending thresholds are exact decimal values in the programme's own currency.
  const delta = parseMoney(target, currency) - parseMoney(current, currency);
  return formatMoney(delta > 0n ? delta : 0n, currency);
}

function progressRows(v: ProgrammeCardView, currency: string): ProgressRow[] {
  const row = (current: string | number, target: string | number, fraction: number, spend = false): ProgressRow => ({
    current: String(current), target: String(target), fraction,
    remaining: remaining(String(current), String(target), spend ? currency : null),
  });
  switch (v.kind) {
    case 'stamps': return [row(v.stamps, v.threshold, v.fraction)];
    case 'streak': return [row(v.streak, v.required, v.fraction)];
    case 'milestones': {
      const next = v.ladder.find((m) => !m.achieved) ?? v.ladder.at(-1);
      return next ? [row(v.current, next.threshold, v.fraction, v.metric === 'spend')] : [];
    }
    case 'missions': return v.missions.map((m) => row(m.current, m.target, m.fraction, m.objective === 'spend'));
    default: return [];
  }
}

function Places({ places }: { places: RewardWalletPlaces }) {
  const t = useTranslations('loyalty.customer.rewardWallet');
  if (places.scope === 'unavailable') return <p className="text-sm text-neutral-600">{t('locationUnavailable')}</p>;
  return (
    <div className="min-w-0 space-y-1">
      <p className="text-sm font-medium">{t(places.scope === 'all' ? 'allBranches' : 'restrictedBranches')}</p>
      <ul className="grid gap-1 text-sm text-neutral-700">
        {places.branches.map((branch, i) => (
          <li key={i} className="break-words">
            <bdi>{branch.name}</bdi>
            {branch.address.length ? <span> · <bdi>{branch.address.join(', ')}</bdi></span> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

function WalletOffer({ offer, points, businessId }: { offer: RewardWalletOffer; points: number; businessId: string }) {
  const t = useTranslations('loyalty.customer.rewardWallet');
  const format = useFormatter();
  const date = (iso: string) => format.dateTime(new Date(iso), { dateStyle: 'medium' });
  const hasProgress = offer.pointsCost !== null && (offer.state === 'ready' || offer.state === 'affordable' || offer.state === 'locked');
  return (
    <li className="min-w-0 space-y-2 rounded-lg border border-neutral-200 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h4 className="break-words font-medium"><bdi>{offer.name}</bdi></h4>
        <Badge variant={offer.state === 'ready' ? 'brand' : 'accent'}>{t(`offerState.${offer.state}`)}</Badge>
      </div>
      {offer.description ? <p dir="auto" className="break-words text-sm text-neutral-600">{offer.description}</p> : null}
      {offer.pointsCost !== null ? <p className="text-sm">{t('offerCost', { cost: offer.pointsCost })}</p> : null}
      {hasProgress && offer.pointsCost !== null && offer.pointsCost > 0 ? (
        <Progress value={points / offer.pointsCost * 100} label={t('progressCount', {
          current: format.number(points), target: format.number(offer.pointsCost),
          remaining: format.number(Math.max(0, offer.pointsCost - points)),
        })} />
      ) : null}
      {offer.startsAt ? <p className="text-xs">{t('starts', { date: date(offer.startsAt) })}</p> : null}
      {offer.expiresAt ? <p className="text-xs">{t('expires', { date: date(offer.expiresAt) })}</p> : null}
      {offer.state === 'ready' ? (
        <details className="space-y-2 text-sm">
          <summary className="cursor-pointer font-medium text-brand-700">{t('viewOptions')}</summary>
          {offer.redemptionAvailability ? <RedemptionScheduleNotice availability={offer.redemptionAvailability} expiry={offer.expiresAt} /> : null}
          <Places places={offer.places} />
          <p>{t('pointsMethod')}</p>
          <Link prefetch={false} href={`/loyalty/dashboard/${encodeURIComponent(businessId)}#loyalty-reward-${encodeURIComponent(offer.id)}`} className="font-medium text-brand-700 underline">{t('openOffer')}</Link>
        </details>
      ) : offer.state === 'affordable' ? <p className="text-sm text-neutral-600">{t('affordableHelp')}</p> : null}
    </li>
  );
}

function WalletRecord({ record }: { record: RewardWalletRecord }) {
  const t = useTranslations('loyalty.customer.rewardWallet');
  const format = useFormatter();
  const date = (iso: string) => format.dateTime(new Date(iso), { dateStyle: 'medium' });
  return (
    <li className="min-w-0 space-y-2 rounded-lg border border-neutral-200 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h4 className="break-words font-medium"><bdi>{record.name ?? t('rewardFallback')}</bdi></h4>
        <Badge variant={record.canVisit ? 'brand' : 'accent'}>{t(`recordState.${record.state}`)}</Badge>
      </div>
      {record.redemptionAvailability ? <RedemptionScheduleNotice availability={record.redemptionAvailability} expiry={record.expiresAt} /> : null}
      <p className="text-xs text-neutral-600">{record.programmeType ? t(`programmeTypes.${record.programmeType}`) : t(`recordType.${record.source}`)}</p>
      {record.description ? <p dir="auto" className="break-words text-sm text-neutral-600">{record.description}</p> : null}
      {record.earnedAt ? <p className="text-xs">{t('earned', { date: date(record.earnedAt) })}</p> : null}
      {record.issuedAt ? <p className="text-xs">{t('issued', { date: date(record.issuedAt) })}</p> : null}
      {record.redeemedAt ? <p className="text-xs">{t('redeemed', { date: date(record.redeemedAt) })}</p> : null}
      {record.expiresAt ? <p className="text-xs">{t('expires', { date: date(record.expiresAt) })}</p> : null}
      {record.pointsUsed !== null ? <p className="text-xs">{t('pointsUsed', { count: record.pointsUsed })}</p> : null}
      {record.canVisit ? (
        <details className="space-y-2 text-sm">
          <summary className="cursor-pointer font-medium text-brand-700">{t('viewOptions')}</summary>
          <Places places={record.places} />
          <p>{t(record.source === 'programme' ? 'earnedMethod' : 'codeMethod')}</p>
          {record.source === 'programme' ? <CardQrAction /> : null}
        </details>
      ) : record.state === 'available' || record.state === 'issued' || record.state === 'reserved' ? (
        <p className="text-sm text-neutral-600">{t('locationUnavailable')}</p>
      ) : null}
    </li>
  );
}

function BusinessWalletCard({ entry, tab }: { entry: RewardWalletBusiness; tab: Tab }) {
  const t = useTranslations('loyalty.customer.rewardWallet');
  const format = useFormatter();
  const name = entry.name ?? t('businessFallback');
  const logo = publicMediaUrl(entry.logoAssetId);
  const type = entry.programme?.programme?.type;
  const v = entry.programme?.programme?.view;
  const offers = tab === 'ready' ? entry.offers.filter((r) => r.state === 'ready')
    : tab === 'progress' ? entry.offers.filter((r) => r.state === 'locked' && r.pointsCost !== null) : tab === 'all' ? entry.offers : [];
  const records = tab === 'ready' ? entry.records.filter((r) => r.canVisit)
    : tab === 'coupons' ? entry.records.filter((r) => r.source !== 'points')
    : tab === 'history' ? entry.records.filter(history) : tab === 'all' ? entry.records : [];
  const nextPoints = entry.offers.filter((r) => r.state === 'locked' && r.pointsCost !== null && r.pointsCost > entry.points)
    .sort((a, b) => a.pointsCost! - b.pointsCost!)[0];
  const count = entry.records.filter((r) => r.source !== 'points' && r.canVisit).length;
  const detailHref = `/loyalty/dashboard/${encodeURIComponent(entry.businessId)}`;
  const showProgress = (tab === 'all' || tab === 'progress') && entry.businessAvailable;
  return (
    <Card>
      <CardHeader>
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-full bg-neutral-100 font-semibold text-neutral-700" aria-hidden="true">
            {logo ? <img src={logo} alt="" width={40} height={40} loading="lazy" className="size-full object-contain" /> : <bdi>{Array.from(name.trim())[0] ?? '?'}</bdi>}
          </span>
          <div className="min-w-0">
            <CardTitle className="break-words"><bdi>{name}</bdi></CardTitle>
            <p className="text-sm text-neutral-600"><bdi>{entry.programme?.design?.programmeName ?? (type ? t(`programmeTypes.${type}`) : t('businessRewards'))}</bdi></p>
            {entry.programme?.design?.programmeName && type ? <p className="text-xs text-neutral-600">{t(`programmeTypes.${type}`)}</p> : null}
          </div>
          {!entry.canRedeem ? <Badge variant="accent">{t(entry.businessAvailable ? 'membershipUnavailable' : 'businessUnavailable')}</Badge> : null}
        </div>
      </CardHeader>
      <CardContent className="min-w-0 space-y-4">
        <div className="flex flex-wrap justify-between gap-2 text-sm">
          <p>{t('pointsBalance', { count: entry.points })}</p>
          <p>{t(entry.moreHistory ? 'couponCountShown' : 'couponCount', { count })}</p>
        </div>
        {entry.redemptionAvailability ? <RedemptionScheduleNotice availability={entry.redemptionAvailability} /> : null}
        {showProgress && entry.programme ? (
          <>
            {v?.kind === 'points' ? (
              <PointsProgrammeCard
                design={entry.programme.design} points={entry.points} images={programmeImages(entry.programme, entry.businessId)}
                rewards={entry.offers.filter((r) => r.state === 'ready' || r.state === 'locked' || r.state === 'affordable')
                  .map((r) => ({ ...r, status: 'active' }))}
                rewardWaiting={false} redeemedBefore={false} walletAvailability={entry.offers.some((r) => r.state === 'ready')}
              />
            ) : v ? <CustomerProgrammeCard card={entry.programme} businessId={entry.businessId} wallet hideQr={!entry.canRedeem} /> : null}
            {v ? progressRows(v, entry.programme.currency).map((row, i) => (
              <Progress key={i} value={row.fraction * 100} label={t('progressCount', { current: row.current, target: row.target, remaining: row.remaining })} />
            )) : null}
          </>
        ) : null}
        {showProgress && nextPoints ? <p className="break-words text-sm">{t('nextReward', { reward: nextPoints.name })}</p> : null}
        {showProgress && entry.tiers?.current ? <p className="break-words text-sm">{t('tier', { name: entry.tiers.current })}</p> : null}
        {showProgress && entry.tiers?.next ? (
          <Progress value={entry.points / entry.tiers.next.minimum * 100} label={t('tierNext', { name: entry.tiers.next.name, count: entry.tiers.next.remaining })} />
        ) : null}
        {entry.businessHours?.length ? (
          <details className="space-y-1 text-sm">
            <summary className="cursor-pointer font-medium">{t('businessHours')}</summary>
            <p className="text-xs text-neutral-600">{t('businessHoursNote')}</p>
            <HoursList hours={entry.businessHours} />
          </details>
        ) : null}
        {entry.previousProgrammes.length > 0 && (tab === 'all' || tab === 'history') ? (
          <details className="space-y-1 text-sm">
            <summary className="cursor-pointer font-medium">{t('pastProgrammes')}</summary>
            <ul className="space-y-1">
              {entry.previousProgrammes.map((p) => (
                <li key={p.id} className="space-y-1">
                  <p><bdi>{p.name ?? t(`programmeTypes.${p.type}`)}</bdi>{p.name ? ` · ${t(`programmeTypes.${p.type}`)}` : ''}</p>
                  {p.snapshot && p.frozenAt ? (
                    <details className="space-y-1">
                      <summary className="cursor-pointer text-neutral-700">{t('frozenProgress', { date: format.dateTime(new Date(p.frozenAt), { dateStyle: 'medium' }) })}</summary>
                      <CustomerProgrammeCard card={p.snapshot} wallet hideQr />
                    </details>
                  ) : null}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
        {offers.length ? (
          <section className="space-y-2">
            <h3 className="font-semibold">{t('offers')}</h3>
            <p className="text-xs text-neutral-600">{t('sharedBalance')}</p>
            <ul className="grid gap-2 md:grid-cols-2">{offers.map((offer) => <WalletOffer key={offer.id} offer={offer} businessId={entry.businessId} points={entry.points} />)}</ul>
          </section>
        ) : null}
        {records.length ? (
          <section className="space-y-2">
            <h3 className="font-semibold">{t(tab === 'history' ? 'filters.history' : 'records')}</h3>
            <ul className="grid gap-2 md:grid-cols-2">{records.map((record, i) => <WalletRecord key={i} record={record} />)}</ul>
          </section>
        ) : null}
        {tab === 'all' && !offers.length && !records.length ? <p className="text-sm text-neutral-600">{t('noRewards')}</p> : null}
        {entry.moreHistory && (tab === 'history' || tab === 'all' || tab === 'coupons') ? <p className="text-xs text-neutral-600">{t('recentOnly')}</p> : null}
        {entry.businessAvailable ? <Link href={detailHref} prefetch={false} className="block text-sm font-medium text-brand-700 underline">{t('businessDetails')}</Link> : null}
      </CardContent>
    </Card>
  );
}

export function RewardWalletView({ wallet, tab, offset }: { wallet: CustomerRewardWalletDto; tab: Tab; offset: number }) {
  const t = useTranslations('loyalty.customer.rewardWallet');
  const legacy = useTranslations('loyalty.customer.wallet');
  const shown = wallet.businesses.filter((entry) => walletMatches(entry, tab));
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold text-neutral-900">{t('title')}</h1>
        <p className="text-sm text-neutral-600">{t('intro')}</p>
      </header>
      <ScanBusinessCard />
      <nav aria-label={legacy('actionsLabel')} className="flex flex-wrap gap-4">
        <a href="/loyalty/dashboard/qr" className="text-brand-700 underline">{legacy('showQr')}</a>
        <a href="/loyalty/dashboard/settlements" className="text-brand-700 underline">{legacy('settlements')}</a>
      </nav>
      <nav aria-label={t('filtersLabel')} className="flex flex-wrap gap-2">
        {TABS.map((value) => (
          // A full page load preserves the scanner document's existing camera permission policy.
          <a key={value} href={walletHref(value, offset)} aria-current={tab === value ? 'page' : undefined}
            className={`rounded-lg border px-3 py-2 text-sm font-medium ${tab === value ? 'border-brand-500 text-brand-700' : 'border-neutral-200 text-neutral-700'}`}>
            {t(`filters.${value}`)}
          </a>
        ))}
      </nav>
      {shown.length ? <ul className="grid min-w-0 gap-4">{shown.map((entry) => <li className="min-w-0" key={entry.businessId}><BusinessWalletCard entry={entry} tab={tab} /></li>)}</ul>
        : <Card><CardHeader><CardTitle>{wallet.businesses.length || offset > 0 ? t(`empty.${tab}`) : legacy('emptyTitle')}</CardTitle>
          {!wallet.businesses.length && offset === 0 ? <p className="text-sm text-neutral-600">{legacy('emptyDescription')}</p> : null}</CardHeader></Card>}
      {offset || wallet.hasMore ? (
        <nav aria-label={t('pages')} className="space-y-2">
          <p className="text-xs text-neutral-600">{t('pageFilters')}</p>
          <div className="flex flex-wrap gap-3">
            {offset > 0 ? <a href={walletHref(tab, Math.max(0, offset - PAGE_SIZE))} className="text-brand-700 underline">{t('previous')}</a> : null}
            {wallet.hasMore ? <a href={walletHref(tab, offset + PAGE_SIZE)} className="text-brand-700 underline">{t('next')}</a> : null}
          </div>
        </nav>
      ) : null}
    </div>
  );
}
