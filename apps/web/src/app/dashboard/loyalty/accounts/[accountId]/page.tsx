import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { LoyaltyAccountDto, LoyaltyTransactionDto } from '@echo-grid-feedback/shared-types';
import { getActiveBusiness } from '@/lib/business';
import { getMyAccess } from '@/lib/permissions';
import { managementGate } from '@/lib/workspace-guard';
import { apiFetch, ApiError } from '@/lib/api-client';
import { RestrictedPanel } from '@/components/workspace/restricted-panel';
import { Card, CardContent } from '@/components/ui';
import { AccountDialog } from '../../account-dialog';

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

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-4">
      <Link className="text-sm underline" href="/dashboard/loyalty">{t('staff.subnav.accounts')}</Link>
      <header>
        <p className="text-sm">{business.name}</p>
        <h1 className="break-words text-2xl font-semibold">{label}</h1>
      </header>
      <Card>
        <CardContent className="flex flex-col gap-3 p-4">
          <h2 className="text-lg font-semibold">{t('staff.serve.card.title')}</h2>
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div><dt>{t('directory.columns.status')}</dt><dd className="font-semibold">{t('directory.status.' + membershipStatus)}</dd></div>
            <div><dt>{t('staff.accounts.pointsLabel')}</dt><dd className="text-2xl font-semibold">{format.number(account.points)}</dd></div>
            <div><dt>{t('staff.serve.card.visits')}</dt><dd>{format.number(account.visitCount)}</dd></div>
            <div><dt>{account.lastVisitAt ? t('staff.serve.card.lastVisit', { date: format.dateTime(new Date(account.lastVisitAt), 'short') }) : t('staff.accounts.noVisits')}</dt></div>
          </dl>
          {account.status === 'suspended' && <p>{t('staff.accounts.suspended')}</p>}
        </CardContent>
      </Card>
      <Card>
        <CardContent className="flex flex-col gap-3 p-4">
          <h2 className="text-lg font-semibold">{t('directory.columns.status')}</h2>
          <dl className="grid gap-3 sm:grid-cols-2">
            {(['joined', 'left', 'suspended', 'business_exited', 'closed'] as const).map((event) => {
              const at = workspace.membershipDates?.[event];
              return at ? (
                <div key={event}>
                  <dt>{event === 'joined' ? t('directory.columns.joined') : t('directory.status.' + event)}</dt>
                  <dd><time dateTime={at}>{format.dateTime(new Date(at), 'short')}</time></dd>
                </div>
              ) : null;
            })}
          </dl>
          {membershipStatus !== 'active' && <p role="status">{t('customer.rewardWallet.membershipUnavailable')}</p>}
        </CardContent>
      </Card>
      <Link className="underline" href={href + '/rewards'}>{t('customer.rewardWallet.businessRewards')}</Link>
      {(canPurchase || canAdjust) && (
        <Card>
          <CardContent className="flex flex-col items-start gap-3 p-4">
            <h2 className="text-lg font-semibold">{t('staff.title')}</h2>
            <AccountDialog key={accountId + ':' + canPurchase + ':' + canAdjust} accountId={accountId} customerLabel={label} canPurchase={canPurchase} canAdjust={canAdjust} />
          </CardContent>
        </Card>
      )}
      <Card>
        <CardContent className="flex flex-col gap-3 p-4">
          <h2 className="text-lg font-semibold">{t('customer.businessDashboard.recentActivityHeading')}</h2>
          {history.length === 0 ? <p>{t('customer.qrActivity.empty')}</p> : (
            <ul className="divide-y">
              {history.slice(0, PAGE_SIZE).map((entry) => (
                <li key={entry.id} className="flex flex-wrap items-start justify-between gap-2 py-3">
                  <div className="min-w-0 break-words">
                    <p className="font-medium">{typeLabels[entry.type] ?? entry.type}</p>
                    <time dateTime={entry.createdAt} className="text-sm">{format.dateTime(new Date(entry.createdAt), 'short')}</time>
                    {entry.notes && <p className="text-sm">{entry.notes}</p>}
                  </div>
                  <div className="text-end">
                    <p className="font-semibold">{format.number(entry.points, { signDisplay: 'exceptZero' })} {t('directory.columns.points')}</p>
                    {entry.purchaseAmount !== null && <p className="text-sm">{t('staff.accountDialog.purchaseAmountLabel')}: {entry.purchaseAmount}</p>}
                  </div>
                </li>
              ))}
            </ul>
          )}
          <nav aria-label={t('directory.paging')} className="flex flex-wrap gap-4">
            {offset > 0 && <Link className="underline" href={href + '?offset=' + (offset - PAGE_SIZE)}>{t('directory.previous')}</Link>}
            {history.length > PAGE_SIZE && offset < 100000 && <Link className="underline" href={href + '?offset=' + (offset + PAGE_SIZE)}>{t('directory.next')}</Link>}
          </nav>
        </CardContent>
      </Card>
    </div>
  );
}
