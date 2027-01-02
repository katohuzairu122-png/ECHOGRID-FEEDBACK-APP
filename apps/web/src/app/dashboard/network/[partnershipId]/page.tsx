import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { BusinessNetworkRoleDenied } from '../role-denied';
import { getActiveBusiness } from '@/lib/business';
import { ApiError, apiFetch } from '@/lib/api-client';
import { getMyAccess } from '@/lib/permissions';
import { CommercialContactCard } from '../commercial-contact';
import { managementGate } from '@/lib/workspace-guard';
import {
  b2bProposalAction,
  createB2bProposalAction,
  sendB2bMessageAction,
  setB2bPartnerMarketingPreferenceAction,
} from '@/lib/actions/b2b';
import { SubmitButton } from '@/components/ui/submit-button';

type Message = { id: string; senderBusinessId: string; body: string; createdAt: string };
type Proposal = {
  id: string;
  proposerBusinessId: string;
  title: string;
  description: string;
  status: string;
  createdAt: string;
};
type PartnerMarketingPreference = { status: 'opted_in' | 'opted_out'; campaignUse: 'disabled' };

export default async function PartnershipWorkspacePage({
  params,
  searchParams,
}: {
  params: Promise<{ partnershipId: string }>;
  searchParams?: Promise<{ error?: string; before?: string; beforeId?: string; proposalOffset?: string }>;
}) {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const blocked = await managementGate();
  if (blocked) return blocked;
  const access = await getMyAccess();
  if (!access.permissions.has('b2b:view'))
    return <BusinessNetworkRoleDenied />;
  const { partnershipId } = await params;
  const t = await getTranslations('b2b.conversation');
  const [dashboard, catalogue, nv] = await Promise.all([getTranslations('b2b.dashboard'), getTranslations('b2b.catalogue'), getTranslations('b2b.nav')]);
  const canManage = access.permissions.has('b2b:manage');
  const filter = await searchParams;
  let messages: Message[] = [];
  let nextMessageCursor: { before: string; beforeId: string } | null = null;
  let proposals: Proposal[] = [];
  let proposalsHaveMore = false;
  const proposalOffsetValue = Number(filter?.proposalOffset ?? 0);
  const proposalOffset = Number.isSafeInteger(proposalOffsetValue) && proposalOffsetValue >= 0 && proposalOffsetValue <= 100_000 ? proposalOffsetValue : 0;
  let marketingPreference: PartnerMarketingPreference | null = null;
  let unavailable = false;
  let commercialError: string | undefined;
  let exits: { id: string; canWithdraw: boolean }[] = [];
  let exitsHaveMore = false;
  try {
    const [messageResult, proposalResult] = await Promise.all([
      apiFetch<{ data: Message[]; page: { nextCursor: { before: string; beforeId: string } | null } }>(
        `/b2b/partnerships/${partnershipId}/messages?${new URLSearchParams({ limit: '100', ...(filter?.before ? { before: filter.before } : {}), ...(filter?.beforeId ? { beforeId: filter.beforeId } : {}) }).toString()}`,
        { businessId: business.id },
      ),
      apiFetch<{ data: Proposal[]; page: { hasMore: boolean } }>(`/b2b/partnerships/${partnershipId}/proposals?limit=20&offset=${proposalOffset}`, {
        businessId: business.id,
      }),
    ]);
    messages = messageResult.data;
    nextMessageCursor = messageResult.page.nextCursor;
    proposals = proposalResult.data;
    proposalsHaveMore = proposalResult.page.hasMore;
  } catch (error) {
    unavailable = true;
    commercialError = error instanceof ApiError ? error.code : undefined;
    if (canManage) {
      const result = await apiFetch<{ data: typeof exits; page: { hasMore: boolean } }>(
        `/b2b/partnerships/${partnershipId}/proposal-exits?limit=20&offset=${proposalOffset}`,
        { businessId: business.id },
      ).catch(() => null);
      exits = result?.data ?? [];
      exitsHaveMore = result?.page.hasMore ?? false;
    }
  }
  if (!unavailable) {
    try {
      marketingPreference = await apiFetch<{ data: PartnerMarketingPreference }>(
        `/b2b/partnerships/${partnershipId}/marketing-preference`,
        { businessId: business.id },
      ).then((result) => result.data);
    } catch {
      marketingPreference = null;
    }
  }
  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-6 p-4 md:p-8">
      <Link href="/dashboard/network/partnerships" className="inline-flex items-center gap-1 self-start text-sm underline">
        <span aria-hidden="true" className="rtl:rotate-180">←</span>{catalogue('back')}
      </Link>
      <header>
        <h1 className="text-3xl font-semibold">{t('title')}</h1>
      </header>
      {filter?.error && (
        <p role="alert" className="rounded border border-red-300 bg-red-50 p-3">
          {t('error')}
        </p>
      )}
      {unavailable ? (
        <>
        <p role="status">
          {commercialError === 'ENTITLEMENT_REQUIRED' ? (
            <>{dashboard('commercialLocked')} <Link href="/dashboard/billing" className="underline">{dashboard('upgradeGrowth')}</Link></>
          ) : commercialError === 'B2B_COUNTERPARTY_NOT_ENTITLED' ? dashboard('partnerUnavailable') : dashboard('readUnavailable')}
        </p>
        {(exits.length > 0 || proposalOffset > 0) && <section className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm">
          <h2>{t('proposals')}</h2>
          <ul className="grid gap-2">
            {exits.map((proposal) => <li key={proposal.id}>
              <form action={b2bProposalAction.bind(null, proposal.canWithdraw ? 'withdraw' : 'decline', proposal.id, partnershipId)}>
                <SubmitButton className="rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm font-medium hover:bg-neutral-50">{t(proposal.canWithdraw ? 'withdraw' : 'declined')} · {proposal.id.slice(0, 8)}</SubmitButton>
              </form>
            </li>)}
          </ul>
          <nav aria-label={t('proposals')} className="mt-3 flex gap-3">
            {proposalOffset > 0 && <Link href={`?proposalOffset=${Math.max(0, proposalOffset - 20)}`}>{t('previousPage')}</Link>}
            {exitsHaveMore && <Link href={`?proposalOffset=${proposalOffset + 20}`}>{t('nextPage')}</Link>}
          </nav>
        </section>}
        </>
      ) : (
        <>
          <CommercialContactCard businessId={business.id} partnershipId={partnershipId} />
          {marketingPreference && (
            <section className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm" aria-labelledby="partner-marketing-title">
              <h2 id="partner-marketing-title" className="text-xl font-semibold">
                {t('partnerMarketingConsent')}
              </h2>
              <p className="mt-2 text-neutral-600">{t('partnerMarketingDisclosure')}</p>
              <p className="mt-2">
                {marketingPreference.status === 'opted_in'
                  ? t('partnerMarketingOptedIn')
                  : t('partnerMarketingOptedOut')}
              </p>
              <p className="mt-1 text-sm text-neutral-600">{t('campaignDeliveryDisabled')}</p>
              {access.permissions.has('b2b:manage') && (
                <form
                  action={setB2bPartnerMarketingPreferenceAction.bind(
                    null,
                    partnershipId,
                    marketingPreference.status === 'opted_in' ? 'withdraw' : 'opt-in',
                  )}
                  className="mt-3 grid gap-3"
                >
                  {marketingPreference.status !== 'opted_in' && (
                    <label className="flex items-start gap-2 text-sm">
                      <input
                        name="consent"
                        type="checkbox"
                        value="b2b-partner-marketing-nonfinancial-v1"
                        required
                        className="mt-1"
                      />
                      <span>{t('partnerMarketingConsentConfirmation')}</span>
                    </label>
                  )}
                  <SubmitButton className="justify-self-start rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm font-medium hover:bg-neutral-50 text-sm">
                    {marketingPreference.status === 'opted_in'
                      ? t('withdrawPartnerMarketingConsent')
                      : t('optInPartnerMarketing')}
                  </SubmitButton>
                </form>
              )}
            </section>
          )}
          <section className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm">
            <h2 className="text-xl font-semibold">{t('messages')}</h2>
            {!messages.length && <p className="mt-3">{t('empty')}</p>}
            {nextMessageCursor && (
              <Link
                href={`/dashboard/network/${partnershipId}?${new URLSearchParams(nextMessageCursor).toString()}`}
                className="mt-3 inline-block text-sm underline"
              >
                {t('loadOlderMessages')}
              </Link>
            )}
            <ol className="mt-3 flex flex-col gap-3">
              {messages.map((message) => (
                <li key={message.id} className="rounded-lg bg-neutral-100 p-3">
                  <p className="text-xs text-neutral-500">
                    {message.senderBusinessId === business.id ? t('self') : t('partner')} ·{' '}
                    {new Date(message.createdAt).toLocaleString()}
                  </p>
                  <p className="mt-1 whitespace-pre-wrap">{message.body}</p>
                </li>
              ))}
            </ol>
            <form
              action={sendB2bMessageAction.bind(null, partnershipId)}
              className="mt-4 grid gap-2"
            >
              <label htmlFor="message-body">{t('message')}</label>
              <textarea
                id="message-body"
                name="body"
                required
                maxLength={4000}
                className="min-h-24 rounded-md border border-neutral-300 bg-white p-3 text-sm text-neutral-900"
              />
              <SubmitButton className="justify-self-start ws-solid rounded-md px-4 py-2 text-sm font-medium">
                {t('send')}
              </SubmitButton>
            </form>
          </section>
          <section className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm">
            <h2 className="text-xl font-semibold">{t('proposals')}</h2>
            {!proposals.length && <p className="mt-3">{t('empty')}</p>}
            <ul className="mt-3 flex flex-col gap-3">
              {proposals.map((proposal) => (
                <li key={proposal.id} className="rounded-lg bg-neutral-100 p-4">
                  <h3 className="font-semibold">{proposal.title}</h3>
                  <p className="mt-2 whitespace-pre-wrap">{proposal.description}</p>
                  <p className="mt-2 text-sm text-neutral-600">
                    {proposal.status === 'accepted'
                      ? t('accepted')
                      : proposal.status === 'declined'
                        ? t('declined')
                        : proposal.status === 'withdrawn' ? t('withdrawnStatus') : t('pending')}
                  </p>
                  {proposal.status === 'pending' && (
                    <div className="mt-3 flex gap-2">
                      {proposal.proposerBusinessId === business.id ? (
                        <form
                          action={b2bProposalAction.bind(
                            null,
                            'withdraw',
                            proposal.id,
                            partnershipId,
                          )}
                        >
                          <SubmitButton confirmMessage={nv('confirm')} className="rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm font-medium hover:bg-neutral-50">{t('withdraw')}</SubmitButton>
                        </form>
                      ) : (
                        <>
                          <form
                            action={b2bProposalAction.bind(
                              null,
                              'accept',
                              proposal.id,
                              partnershipId,
                            )}
                          >
                            <SubmitButton className="rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm font-medium hover:bg-neutral-50">
                              {t('respond')} · {t('accepted')}
                            </SubmitButton>
                          </form>
                          <form
                            action={b2bProposalAction.bind(
                              null,
                              'decline',
                              proposal.id,
                              partnershipId,
                            )}
                          >
                            <SubmitButton confirmMessage={nv('confirm')} className="rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm font-medium hover:bg-neutral-50">
                              {t('respond')} · {t('declined')}
                            </SubmitButton>
                          </form>
                        </>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {(proposalOffset > 0 || proposalsHaveMore) && (
              <nav aria-label={t('proposals')} className="mt-4 flex gap-3">
                {proposalOffset > 0 && (
                  <Link href={`/dashboard/network/${partnershipId}?proposalOffset=${Math.max(0, proposalOffset - 20)}`}>
                    {t('previousPage')}
                  </Link>
                )}
                {proposalsHaveMore && (
                  <Link href={`/dashboard/network/${partnershipId}?proposalOffset=${proposalOffset + 20}`}>
                    {t('nextPage')}
                  </Link>
                )}
              </nav>
            )}
            <form
              action={createB2bProposalAction.bind(null, partnershipId)}
              className="mt-5 grid gap-2"
            >
              <label htmlFor="proposal-title">{t('proposalTitle')}</label>
              <input
                id="proposal-title"
                name="title"
                required
                maxLength={120}
                className="rounded-md border border-neutral-300 bg-white p-3 text-sm text-neutral-900"
              />
              <label htmlFor="proposal-description">{t('proposalDescription')}</label>
              <textarea
                id="proposal-description"
                name="description"
                required
                maxLength={2000}
                className="min-h-28 rounded-md border border-neutral-300 bg-white p-3 text-sm text-neutral-900"
              />
              <SubmitButton className="justify-self-start ws-solid rounded-md px-4 py-2 text-sm font-medium">
                {t('createProposal')}
              </SubmitButton>
            </form>
          </section>
        </>
      )}
    </main>
  );
}
