import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { RewardWalletOffer, RewardWalletRecord } from '@echo-grid-feedback/shared-types';
import { getActiveBusiness } from '@/lib/business';
import { getMyAccess } from '@/lib/permissions';
import { managementGate } from '@/lib/workspace-guard';
import { apiFetch, ApiError } from '@/lib/api-client';
import { RestrictedPanel } from '@/components/workspace/restricted-panel';
import { Card, CardContent } from '@/components/ui';
import { RedemptionScheduleNotice } from '@/components/loyalty-programmes/redemption-schedule-notice';

type Preview = { accountId: string; businessId: string; canRedeem: boolean; offers: RewardWalletOffer[]; records: RewardWalletRecord[]; moreHistory: boolean };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function AccountRewardsPage({ params }: { params: Promise<{ accountId: string }> }) {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const blocked = await managementGate();
  if (blocked) return blocked;
  const access = await getMyAccess();
  const { accountId } = await params;
  if (!access.known || !access.permissions.has('loyalty:accounts:view') || !UUID.test(accountId)) notFound();
  let preview: Preview;
  try {
    preview = await apiFetch<Preview>('/loyalty/accounts/' + accountId + '/rewards', { businessId: business.id, cache: 'no-store' });
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) redirect('/login');
    if (error instanceof ApiError && (error.status === 403 || error.status === 404)) notFound();
    return <RestrictedPanel variant="unavailable" />;
  }
  if (preview.accountId !== accountId || preview.businessId !== business.id) notFound();
  const [t, format] = await Promise.all([getTranslations('loyalty'), getFormatter()]);
  const w = 'customer.rewardWallet.';
  const date = (value: string) => format.dateTime(new Date(value), 'short');
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-4">
      <Link className="text-sm underline" href={'/dashboard/loyalty/accounts/' + accountId}>{t('staff.accountDialog.manageTrigger')}</Link>
      <h1 className="text-2xl font-semibold">{t(w + 'businessRewards')}</h1>
      <p>{t(w + 'sharedBalance')}</p>
      {!preview.canRedeem && <p role="status">{t(w + 'membershipUnavailable')}</p>}
      {preview.canRedeem && access.permissions.has('loyalty:serve') && (
        <Card><CardContent className="flex flex-col gap-2 p-4">
          <p>{t(w + 'earnedMethod')}</p>
          <p>{t(w + 'codeMethod')}</p>
          <Link className="underline" href="/dashboard/loyalty/scan">{t('staff.serve.title')}</Link>
        </CardContent></Card>
      )}
      <Card><CardContent className="flex flex-col gap-3 p-4">
        <h2 className="font-semibold">{t(w + 'offers')}</h2>
        {preview.offers.length === 0 && <p>{t(w + 'noRewards')}</p>}
        <ul className="divide-y">
          {preview.offers.map((offer) => <li key={offer.id} className="space-y-1 py-3">
            <p className="break-words font-semibold"><bdi>{offer.name}</bdi></p>
            <p>{t(w + 'offerState.' + (offer.state === 'ready' && offer.redemptionAvailability?.open === false ? 'unavailable' : offer.state))}</p>
            {offer.pointsCost !== null && <p>{t(w + 'offerCost', { cost: offer.pointsCost })}</p>}
            {offer.state === 'affordable' && <p>{t(w + 'affordableHelp')}</p>}
            {offer.redemptionAvailability && <RedemptionScheduleNotice availability={offer.redemptionAvailability} expiry={offer.expiresAt} />}
            {offer.places.scope === 'unavailable' ? <p>{t(w + 'locationUnavailable')}</p> : <p className="break-words">{offer.places.branches.map((branch) => branch.name).join(' · ')}</p>}
          </li>)}
        </ul>
      </CardContent></Card>
      <Card><CardContent className="flex flex-col gap-3 p-4">
        <h2 className="font-semibold">{t(w + 'records')}</h2>
        {preview.records.length === 0 && <p>{t(w + 'noRewards')}</p>}
        <ul className="divide-y">
          {preview.records.map((record, index) => <li key={index} className="space-y-1 py-3">
            <p className="break-words font-semibold"><bdi>{record.name ?? t(w + 'rewardFallback')}</bdi></p>
            <p>{t(w + 'recordType.' + record.source)} · {t(w + 'recordState.' + record.state)}</p>
            {record.earnedAt && <p>{t(w + 'earned', { date: date(record.earnedAt) })}</p>}
            {record.issuedAt && <p>{t(w + 'issued', { date: date(record.issuedAt) })}</p>}
            {record.redeemedAt && <p>{t(w + 'redeemed', { date: date(record.redeemedAt) })}</p>}
            {record.expiresAt && <p>{t(w + 'expires', { date: date(record.expiresAt) })}</p>}
            {record.pointsUsed !== null && <p>{t(w + 'pointsUsed', { count: record.pointsUsed })}</p>}
            {record.redemptionAvailability && <RedemptionScheduleNotice availability={record.redemptionAvailability} expiry={record.expiresAt} />}
          </li>)}
        </ul>
        {preview.moreHistory && <p>{t(w + 'recentOnly')}</p>}
      </CardContent></Card>
    </div>
  );
}
