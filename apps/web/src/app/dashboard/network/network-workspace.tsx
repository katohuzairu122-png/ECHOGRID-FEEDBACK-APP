import Link from 'next/link';
import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { BusinessNetworkRoleDenied } from './role-denied';
import { getActiveBusiness } from '@/lib/business';
import { ApiError, apiFetch } from '@/lib/api-client';
import { isExpectedB2bGate } from './network-read-gate';
import { getMyAccess } from '@/lib/permissions';
import { managementGate } from '@/lib/workspace-guard';
import { loadB2bTermsBridge } from '@/lib/legal/business-agreement-api';
import { B2bTermsBridgeNote } from '@/components/legal-center/b2b-terms-bridge-note';
import { SectionCard } from '@/components/network/section-card';
import { CommercialOverview, type Overview } from './commercial-overview';
import { ParticipationReadiness } from './participation-readiness';
import { countryOptions } from '@/lib/countries';
import {
  createB2bRequestAction,
  b2bRequestAction,
  terminateB2bPartnershipAction,
  markB2bNotificationReadAction,
  reportB2bItemAction,
  setB2bResearchInvitationPreferenceAction,
  submitB2bResearchResponseAction,
  withdrawB2bResearchResponseAction,
  acceptB2bParticipationTermsAction,
} from '@/lib/actions/b2b';
import { SubmitButton } from '@/components/ui/submit-button';
import { noticeDestination } from '@/lib/network-navigation';

type Participation = {
  status: 'active' | 'suspended' | 'withdrawn' | 'not_enrolled';
  termsVersionId?: string | null;
};
type CurrentTerms = { id: string; version: string; text: string; digest: string };
type ResearchPreference = { status: 'opted_in' | 'opted_out' };
type ResearchQuestion = {
  key: string;
  label: string;
  type: 'rating' | 'single_choice' | 'boolean';
  required: boolean;
  options: string[] | null;
};
type ResearchRequest = {
  id: string;
  title: string;
  status: 'open' | 'closed';
  responseStatus: 'not_submitted' | 'submitted' | 'withdrawn';
  questions: ResearchQuestion[];
};
type Page<T> = { data: T[]; page: { hasMore?: boolean; limit: number; offset: number } };
type Profile = {
  businessId: string;
  handle: string;
  category: string | null;
  displayName: string;
  summary: string | null;
  description: string | null;
  websiteUrl: string | null;
  available: boolean;
  locations: Array<{
    label: string;
    city: string | null;
    region: string | null;
    countryCode: string | null;
  }>;
};
type Directory = {
  data: Profile[];
  categories: Array<{ id: string; name: string; groupKey: string | null }>;
  page: { hasMore: boolean };
};
type Request = {
  id: string;
  requesterBusinessId: string;
  targetBusinessId: string;
  status: string;
  reason: string | null;
  expiresAt: string;
  createdAt: string;
};
type Partnership = {
  id: string;
  status: string;
  counterpartyBusinessId: string;
  createdAt: string;
};
type Notice = {
  notification: { id: string; eventType: string; subject: string; body: string; createdAt: string };
  readAt: string | null;
};
type Unread = { partnershipId: string; count: number };

/** `gate` carries the stable 403 code when a read is refused on purpose (participation, verification or plan), so each section can
 * say what is missing and where to fix it instead of showing an empty list. */
type ReadResult<T> = { data: T | null; unavailable: boolean; gate: string | null };
const NOT_READ = { data: null, unavailable: false, gate: null } as const;
type Category = { id: string; name: string; groupKey: string | null };

function parseOffset(value?: string): number {
  const offset = Number(value ?? 0);
  return Number.isSafeInteger(offset) && offset >= 0 && offset <= 100_000 ? offset : 0;
}

function pageHref(
  filters: { q?: string; categoryId?: string; city?: string; countryCode?: string },
  offsetKey: 'directoryOffset' | 'incomingOffset' | 'outgoingOffset' | 'partnershipOffset' | 'notificationOffset',
  offset: number,
): string {
  const params = new URLSearchParams();
  for (const key of ['q', 'categoryId', 'city', 'countryCode'] as const) {
    const value = filters[key];
    if (value) params.set(key, value);
  }
  if (offset > 0) params.set(offsetKey, String(offset));
  const base = offsetKey === 'directoryOffset' ? NETWORK_VIEW_HREF.discover : offsetKey === 'notificationOffset' ? NETWORK_VIEW_HREF.notifications : NETWORK_VIEW_HREF.partnerships;
  return base + '?' + params.toString();
}

async function maybe<T>(
  path: string,
  businessId: string,
  options: { allowNotFound?: boolean; extraGates?: readonly string[] } = {},
): Promise<ReadResult<T>> {
  try {
    return { data: await apiFetch<T>(path, { businessId }), unavailable: false, gate: null };
  } catch (error) {
    // A missing current-terms document is an expected pre-activation state.
    const expectedAbsence = options.allowNotFound === true && error instanceof ApiError && error.status === 404;
    // Terms, verification and participation are REQUIRED before most reads; the API answers those with a stable 403 code. That is the
    // restriction working, not a data outage, so it is not reported as "temporarily unavailable" (the restriction itself is shown elsewhere).
    const gate = isExpectedB2bGate(error, options.extraGates) ? error.code : null;
    return { data: null, unavailable: !expectedAbsence && gate === null, gate };
  }
}

export type NetworkView = 'discover' | 'partnerships' | 'notifications' | 'overview' | 'collaboration' | 'settings';
export const NETWORK_VIEW_HREF: Record<NetworkView, string> = {
  discover: '/dashboard/network', partnerships: '/dashboard/network/partnerships', notifications: '/dashboard/network/notifications',
  overview: '/dashboard/network/overview', collaboration: '/dashboard/network/collaboration', settings: '/dashboard/network/settings',
};

/** TSL-UX-B2B-R01A: one Business Network route. Each route reads ONLY what its own view shows (the former single page read everything on every load). */
export async function NetworkWorkspace({
  view,
  searchParams,
}: {
  view: NetworkView;
  searchParams?: Promise<{
    q?: string;
    categoryId?: string;
    city?: string;
    countryCode?: string;
    directoryOffset?: string;
    incomingOffset?: string;
    outgoingOffset?: string;
    partnershipOffset?: string;
    notificationOffset?: string;
    error?: string;
  }>;
}) {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const blocked = await managementGate();
  if (blocked) return blocked;
  const access = await getMyAccess();
  if (!access.permissions.has('b2b:view'))
    return <BusinessNetworkRoleDenied />;
  const t = await getTranslations('b2b.dashboard');
  const st = await getTranslations('b2b.networkStatus');
  const locale = await getLocale();
  const b2bBridge = await loadB2bTermsBridge();
  const want = (...views: NetworkView[]) => views.includes(view);
  const nav = await getTranslations('b2b.nav');
  const [commercial, catalogue, overview, overviewT, engagementT] = await Promise.all([
    want('discover', 'partnerships', 'collaboration', 'overview') ? maybe<{ allowed: boolean }>('/b2b/commercial-access', business.id) : NOT_READ,
    want('discover', 'settings') ? maybe<{ version: number }>('/b2b/catalogue/profile', business.id, { allowNotFound: true }) : NOT_READ,
    want('overview') ? maybe<Overview>('/b2b/overview', business.id) : NOT_READ,
    getTranslations('b2b.overview'),
    getTranslations('b2b.engagement'),
  ]);
  const hasCommercial = commercial.data?.allowed === true;
  const canManage = access.permissions.has('b2b:manage');
  const filters = await searchParams;
  const directoryOffset = parseOffset(filters?.directoryOffset);
  const incomingOffset = parseOffset(filters?.incomingOffset);
  const outgoingOffset = parseOffset(filters?.outgoingOffset);
  const partnershipOffset = parseOffset(filters?.partnershipOffset);
  const notificationOffset = parseOffset(filters?.notificationOffset);
  const [
    participationRead,
    currentTermsRead,
    researchPreferenceRead,
    researchRequestsRead,
    directoryRead,
    incomingRead,
    outgoingRead,
    partnershipsRead,
    notificationsRead,
    unreadRead,
    categoriesRead,
  ] = await Promise.all([
    want('discover', 'settings') ? maybe<Participation>('/b2b/participation', business.id) : NOT_READ,
    want('settings') ? maybe<CurrentTerms>('/b2b/participation/terms/current', business.id, { allowNotFound: true }) : NOT_READ,
    want('collaboration') ? maybe<ResearchPreference>('/b2b/research/preference', business.id) : NOT_READ,
    want('collaboration') && hasCommercial ? maybe<ResearchRequest[]>('/b2b/research/requests', business.id) : NOT_READ,
    !want('discover') ? NOT_READ : maybe<Directory>(
      `/b2b/directory?limit=20&offset=${directoryOffset}${filters?.q ? `&q=${encodeURIComponent(filters.q)}` : ''}${filters?.categoryId ? `&categoryId=${encodeURIComponent(filters.categoryId)}` : ''}${filters?.city ? `&city=${encodeURIComponent(filters.city)}` : ''}${filters?.countryCode ? `&countryCode=${encodeURIComponent(filters.countryCode)}` : ''}`,
      business.id,
    ),
    !want('partnerships') ? NOT_READ : maybe<Page<Request>>(`/b2b/partnership-requests/incoming?limit=20&offset=${incomingOffset}`, business.id),
    !want('partnerships') ? NOT_READ : maybe<Page<Request>>(`/b2b/partnership-requests/outgoing?limit=20&offset=${outgoingOffset}`, business.id),
    !want('partnerships') ? NOT_READ : maybe<Page<Partnership>>(`/b2b/partnerships?limit=20&offset=${partnershipOffset}`, business.id),
    !want('notifications') ? NOT_READ : maybe<Page<Notice>>(`/b2b/notifications?limit=20&offset=${notificationOffset}`, business.id),
    want('partnerships') && hasCommercial && access.permissions.has('b2b:message') ? maybe<{ data: Unread[] }>('/b2b/unread', business.id, { extraGates: ['B2B_ACCESS_DENIED'] }) : NOT_READ,
    want('discover') ? maybe<{ data: Category[] }>('/b2b/categories', business.id) : NOT_READ,
  ]);
  // B2B-ACTIVATION-01 (01H): name every section whose read failed, so a failed request is never mistaken for "nothing to show".
  const reads: Array<[string, ReadResult<unknown>]> = [
    [overviewT('title'), overview],
    [st('section.commercialAccess'), commercial],
    [t('participation'), participationRead],
    [st('section.terms'), currentTermsRead],
    [t('researchInvitations'), researchPreferenceRead],
    [t('researchStudies'), researchRequestsRead],
    [t('directory'), directoryRead],
    [t('incoming'), incomingRead],
    [t('outgoing'), outgoingRead],
    [t('partnerships'), partnershipsRead],
    [t('notifications'), notificationsRead],
    [st('section.unread'), unreadRead],
    [st('category'), categoriesRead],
  ];
  const unavailableSections = reads.filter(([, result]) => result.unavailable).map(([label]) => label);
  const hasUnavailableRead = unavailableSections.length > 0;
  const listFormat = new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' });
  const categories = categoriesRead.data?.data ?? directoryRead.data?.categories ?? [];
  const countries = countryOptions(locale);
  const stateLabels = {
    unavailable: st('state.unavailable'),
    retry: t('reload'),
    participation: st('state.participationRequired'),
    participationCta: st('state.participationCta'),
    verification: st('state.verificationRequired'),
    verificationCta: st('state.verificationCta'),
    plan: st('state.planRequired'),
    planCta: t('upgradeGrowth'),
  };
  const participation = participationRead.data;
  const currentTerms = currentTermsRead.data;
  const researchPreference = researchPreferenceRead.data;
  const researchRequests = researchRequestsRead.data;
  const directory = directoryRead.data;
  const incoming = incomingRead.data;
  const outgoing = outgoingRead.data;
  const partnerships = partnershipsRead.data;
  const notifications = notificationsRead.data;
  const unread = unreadRead.data;
  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-8 p-4 md:p-8">
      {/* LEGAL-CENTER-01G: an accurate status about B2B participation terms; the existing terms section below owns acceptance. */}
      <h1 className="text-3xl font-semibold">{nav(view)}</h1>
      {view === 'settings' && b2bBridge && participation?.status !== 'active' ? <B2bTermsBridgeNote status={b2bBridge} /> : null}
      {view === 'discover' && (
        <>
          {participation && participation.status !== 'active' && (
            <aside data-testid="network-participation-prompt" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-500 bg-brand-50/40 p-4">
              <p>{nav('prompt')}</p>
              <Link href={NETWORK_VIEW_HREF.settings} className="font-medium underline underline-offset-4">{nav('promptCta')}</Link>
            </aside>
          )}
          <nav aria-label={nav('tabsLabel')} data-testid="network-discover-tabs" className="flex flex-wrap gap-2">
            <Link href={NETWORK_VIEW_HREF.discover} aria-current="page" className="inline-flex min-h-10 items-center rounded-full border border-brand-500 bg-brand-50 px-4 text-sm font-semibold">{nav('businesses')}</Link>
            {catalogue.data && (
              <>
                <Link href="/dashboard/network/catalogue/discover?kind=raw_material_supplied" className="inline-flex min-h-10 items-center rounded-full border border-neutral-200 px-4 text-sm font-medium hover:bg-neutral-50">{nav('materials')}</Link>
                <Link href="/dashboard/network/catalogue/discover?kind=service_offered" className="inline-flex min-h-10 items-center rounded-full border border-neutral-200 px-4 text-sm font-medium hover:bg-neutral-50">{nav('services')}</Link>
              </>
            )}
          </nav>
        </>
      )}
      {view === 'overview' && (<>
{overview.data && <CommercialOverview data={overview.data} />}
      {overview.data && overview.data.participation !== 'active' && (
        <ParticipationReadiness data={overview.data} canManage={canManage} />
      )}
</>)}
      {commercial.data?.allowed === false && (
        <aside className="rounded-xl border border-brand-500 bg-brand-50/40 p-4">
          <p>{t('commercialLocked')}</p>
          <Link href="/dashboard/billing" className="font-medium underline underline-offset-4">{t('upgradeGrowth')}</Link>
        </aside>
      )}
      {filters?.error && (
        <p role="alert" className="rounded-md border border-red-300 bg-red-50 p-3">
          {t('error')}
        </p>
      )}
      {hasUnavailableRead && (
        <div role="alert" className="rounded-md border border-amber-300 bg-amber-50 text-amber-900 p-3">
          <p>{st('readUnavailableSections', { sections: listFormat.format(unavailableSections) })}</p>
          <a href={NETWORK_VIEW_HREF[view]} className="mt-2 inline-block underline">
            {t('reload')}
          </a>
        </div>
      )}
      {filters?.error === undefined && filters && (
        <p role="status" className="sr-only">
          {t('updated')}
        </p>
      )}
      {view === 'settings' && catalogue.data && (
        <SectionCard headingId="settings-links-title" title={nav('settings')}>
          <ul className="mt-1 flex flex-col gap-1" data-testid="network-settings-links">
            <li><Link href="/dashboard/network/catalogue" className="flex min-h-11 items-center underline underline-offset-4">{overviewT('commercialProfile')}</Link></li>
            <li><Link href="/dashboard/network/catalogue" className="flex min-h-11 items-center underline underline-offset-4">{overviewT('manageListings')}</Link></li>
          </ul>
        </SectionCard>
      )}
      {view === 'settings' && (<>
<SectionCard headingId="participation-title" title={t('participation')}>
        {!participation || participation.status === 'not_enrolled' ? (
          <p className="mt-2 text-neutral-600">{t('notEnrolled')}</p>
        ) : (
          <p className="mt-2">
            {participation.status === 'active'
              ? t('active')
              : participation.status === 'suspended'
                ? t('suspended')
                : t('withdrawn')}
          </p>
        )}
        {currentTerms && (
          <div className="mt-4 rounded-lg bg-neutral-50 p-4">
            <h3 className="font-semibold">
              {t('termsHeading', { version: currentTerms.version })}
            </h3>
            <pre className="mt-3 whitespace-pre-wrap font-sans text-sm">{currentTerms.text}</pre>
            {access.permissions.has('b2b:manage') &&
              participation?.termsVersionId !== currentTerms.id &&
              // An acceptance already waiting for platform enrollment is shown in the readiness checklist; do not ask for it again.
              overview.data?.terms?.awaitingEnrollment !== true && (
                <form
                  action={acceptB2bParticipationTermsAction.bind(null, currentTerms.version)}
                  className="mt-4 grid gap-3"
                >
                  <label className="flex items-start gap-2 text-sm">
                    <input
                      name="consent"
                      type="checkbox"
                      value={currentTerms.version}
                      required
                      className="mt-1"
                    />
                    <span>{t('termsConsent')}</span>
                  </label>
                  <SubmitButton className="w-fit rounded bg-slate-900 px-4 py-2 text-white">
                    {t('acceptTerms')}
                  </SubmitButton>
                </form>
              )}
          </div>
        )}
      </SectionCard>
</>)}
      {view === 'collaboration' && (<>
<SectionCard headingId="research-title" title={t('researchInvitations')}>
        <p className="mt-2 text-neutral-600">{t('researchInvitationDisclosure')}</p>
        <p className="mt-2">
          {researchPreference?.status === 'opted_in' ? t('researchOptedIn') : t('researchOptedOut')}
        </p>
        {access.permissions.has('b2b:manage') && researchPreference && (
          <form
            action={setB2bResearchInvitationPreferenceAction.bind(
              null,
              researchPreference.status === 'opted_in' ? 'withdraw' : 'opt-in',
            )}
            className="mt-3 grid gap-3"
          >
            {researchPreference.status !== 'opted_in' && (
              <label className="flex items-start gap-2 text-sm">
                <input
                  name="consent"
                  type="checkbox"
                  value="b2b-research-invitations-v1"
                  required
                  className="mt-1"
                />
                <span>{t('researchConsentConfirmation')}</span>
              </label>
            )}
            <SubmitButton className="rounded border px-3 py-2 text-sm">
              {researchPreference.status === 'opted_in'
                ? t('withdrawResearchInvitations')
                : t('optInResearchInvitations')}
            </SubmitButton>
          </form>
        )}
      </SectionCard>
      {researchPreference?.status === 'opted_in' && researchRequests && (
        <SectionCard headingId="research-requests-title" title={t('researchStudies')}>
          {researchRequests.length === 0 ? (
            <p className="mt-2 text-neutral-600">{t('noResearchStudies')}</p>
          ) : (
            <ul className="mt-4 grid gap-4">
              {researchRequests.map((request) => (
                <li key={request.id} className="rounded-lg border p-4">
                  <h3 className="font-semibold">{request.title}</h3>
                  {request.responseStatus === 'submitted' ? (
                    <div className="mt-3 flex flex-wrap items-center gap-3">
                      <p className="text-sm text-neutral-600">{t('researchResponseSubmitted')}</p>
                      <form action={withdrawB2bResearchResponseAction.bind(null, request.id)}>
                        <SubmitButton confirmMessage={nav('confirm')} className="rounded border px-3 py-2 text-sm">
                          {t('withdrawResearchResponse')}
                        </SubmitButton>
                      </form>
                    </div>
                  ) : request.responseStatus === 'withdrawn' ? (
                    <p className="mt-3 text-sm text-neutral-600">
                      {t('researchResponseWithdrawn')}
                    </p>
                  ) : request.status !== 'open' ? (
                    <p className="mt-3 text-sm text-neutral-600">{t('researchStudyClosed')}</p>
                  ) : (
                    <form
                      action={submitB2bResearchResponseAction.bind(null, request.id)}
                      className="mt-4 grid gap-4"
                    >
                      {request.questions.map((question) => (
                        <label key={question.key} className="grid gap-2 text-sm">
                          <span>
                            {question.label}
                            {question.required ? ' *' : ''}
                          </span>
                          {question.type === 'rating' ? (
                            <select
                              name={`rating:${question.key}`}
                              required={question.required}
                              className="rounded border px-3 py-2"
                            >
                              <option value="">{t('selectResearchAnswer')}</option>
                              {Array.from({ length: 10 }, (_, index) => index + 1).map((value) => (
                                <option key={value} value={value}>
                                  {value}
                                </option>
                              ))}
                            </select>
                          ) : question.type === 'boolean' ? (
                            <select
                              name={`boolean:${question.key}`}
                              required={question.required}
                              className="rounded border px-3 py-2"
                            >
                              <option value="">{t('selectResearchAnswer')}</option>
                              <option value="true">{t('yes')}</option>
                              <option value="false">{t('no')}</option>
                            </select>
                          ) : (
                            <select
                              name={`choice:${question.key}`}
                              required={question.required}
                              className="rounded border px-3 py-2"
                            >
                              <option value="">{t('selectResearchAnswer')}</option>
                              {question.options?.map((option) => (
                                <option key={option} value={option}>
                                  {option}
                                </option>
                              ))}
                            </select>
                          )}
                        </label>
                      ))}
                      <label className="flex items-start gap-2 text-sm">
                        <input
                          name="consent"
                          type="checkbox"
                          value="b2b-research-response-v1"
                          required
                          className="mt-1"
                        />
                        <span>{t('researchResponseConsent')}</span>
                      </label>
                      <SubmitButton className="w-fit rounded bg-slate-900 px-4 py-2 text-white">
                        {t('submitResearchResponse')}
                      </SubmitButton>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      )}
</>)}
      {view === 'discover' && (<>
<SectionCard id="commercial-directory" headingId="directory-title" title={t('directory')}>
        <form method="get" className="my-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="grid gap-1 text-sm">
            {t('search')}
            <input
              name="q"
              defaultValue={filters?.q}
              maxLength={80}
              className="rounded border px-3 py-2"
            />
          </label>
          <label className="grid gap-1 text-sm">
            {st('category')}
            <select
              name="categoryId"
              defaultValue={filters?.categoryId ?? ''}
              className="rounded border px-3 py-2"
            >
              <option value="">{st('allCategories')}</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            {t('city')}
            <input
              name="city"
              defaultValue={filters?.city}
              maxLength={80}
              className="rounded border px-3 py-2"
            />
          </label>
          <label className="grid gap-1 text-sm">
            {st('country')}
            <input
              name="countryCode"
              list="b2b-country-options"
              defaultValue={filters?.countryCode}
              maxLength={2}
              pattern="[A-Za-z]{2}"
              autoComplete="country"
              placeholder={st('countryPlaceholder')}
              className="rounded border px-3 py-2"
            />
            <datalist id="b2b-country-options">
              {countries.map((country) => (
                <option key={country.code} value={country.code}>
                  {country.name}
                </option>
              ))}
            </datalist>
          </label>
          <SubmitButton className="rounded bg-slate-900 px-4 py-2 text-white sm:col-span-2 lg:col-span-4">
            {t('applyFilters')}
          </SubmitButton>
        </form>
        {!directory ? (
          <SectionState read={directoryRead} labels={stateLabels} />
        ) : directory.data.length === 0 ? (
          <p>{t('empty')}</p>
        ) : (
          <ul className="grid gap-4 md:grid-cols-2">
            {directory.data.map((profile) => (
              <li key={profile.businessId} className="rounded-lg bg-neutral-50 p-4">
                <h3 className="font-semibold">
                  <Link
                    href={`/dashboard/network/business/${profile.handle}`}
                    className="underline"
                  >
                    {profile.displayName}
                  </Link>
                </h3>
                {profile.category && <p className="text-sm text-neutral-600">{profile.category}</p>}
                {profile.summary && <p className="mt-2">{profile.summary}</p>}
                {profile.locations[0] && (
                  <p className="mt-2 text-sm text-neutral-600">
                    {[
                      profile.locations[0].city,
                      profile.locations[0].region,
                      profile.locations[0].countryCode,
                    ]
                      .filter(Boolean)
                      .join(', ')}
                  </p>
                )}
                <p className="mt-2 text-sm">
                  {hasCommercial && (profile.available ? t('available') : t('alreadyPartnered'))}
                </p>
                {hasCommercial && canManage && profile.available && (
                  <form
                    action={createB2bRequestAction.bind(null, profile.handle)}
                    className="mt-3 grid gap-2"
                  >
                    <label className="grid gap-1 text-sm">
                      {t('requestReason')}
                      <textarea
                        name="reason"
                        required
                        minLength={1}
                        maxLength={1000}
                        className="rounded border p-2"
                      />
                    </label>
                    <SubmitButton className="justify-self-start rounded bg-slate-900 px-3 py-2 text-sm text-white">
                      {t('sendRequest')}
                    </SubmitButton>
                  </form>
                )}
                <form
                  action={reportB2bItemAction.bind(
                    null,
                    profile.businessId,
                    'business',
                    profile.businessId,
                  )}
                  className="mt-3 flex flex-wrap items-center gap-2"
                >
                  <label htmlFor={`report-${profile.businessId}`} className="sr-only">
                    {t('reportReason')}
                  </label>
                  <select
                    id={`report-${profile.businessId}`}
                    name="reasonCode"
                    className="rounded border px-2 py-1 text-sm"
                    defaultValue="other"
                  >
                    <option value="spam">{engagementT('reportReason.spam')}</option>
                    <option value="misrepresentation">{engagementT('reportReason.misrepresentation')}</option>
                    <option value="unauthorized_content">{engagementT('reportReason.unauthorized_content')}</option>
                    <option value="harassment">{engagementT('reportReason.harassment')}</option>
                    <option value="other">{engagementT('reportReason.other')}</option>
                  </select>
                  <SubmitButton className="text-sm underline">{t('report')}</SubmitButton>
                </form>
              </li>
            ))}
          </ul>
        )}
        {directory && (directoryOffset > 0 || directory.page.hasMore) && (
          <nav aria-label={t('directoryPagination')} className="mt-4 flex gap-3">
            {directoryOffset > 0 && (
              <Link href={pageHref(filters ?? {}, 'directoryOffset', Math.max(0, directoryOffset - 20))}>
                {t('previousPage')}
              </Link>
            )}
            {directory.page.hasMore && (
              <Link href={pageHref(filters ?? {}, 'directoryOffset', directoryOffset + 20)}>
                {t('nextPage')}
              </Link>
            )}
          </nav>
        )}
      </SectionCard>
</>)}
      {view === 'partnerships' && (<>
<div className="grid gap-6 md:grid-cols-2">
        <RequestList
          title={t('incoming')}
          requests={incoming?.data ?? []}
          direction="incoming"
          empty={incoming ? t('empty') : <SectionState read={incomingRead} labels={stateLabels} />}
          actionLabels={t}
          confirmMessage={nav('confirm')}
          canManage={canManage}
          hasCommercial={hasCommercial}
          pageOffset={incomingOffset}
          hasMore={incoming?.page.hasMore ?? false}
          previousHref={pageHref(filters ?? {}, 'incomingOffset', Math.max(0, incomingOffset - 20))}
          nextHref={pageHref(filters ?? {}, 'incomingOffset', incomingOffset + 20)}
        />
        <RequestList
          title={t('outgoing')}
          requests={outgoing?.data ?? []}
          direction="outgoing"
          empty={outgoing ? t('empty') : <SectionState read={outgoingRead} labels={stateLabels} />}
          actionLabels={t}
          confirmMessage={nav('confirm')}
          canManage={canManage}
          hasCommercial={hasCommercial}
          pageOffset={outgoingOffset}
          hasMore={outgoing?.page.hasMore ?? false}
          previousHref={pageHref(filters ?? {}, 'outgoingOffset', Math.max(0, outgoingOffset - 20))}
          nextHref={pageHref(filters ?? {}, 'outgoingOffset', outgoingOffset + 20)}
        />
      </div>
      <SectionCard id="commercial-partnerships" headingId="partnerships-title" title={t('partnerships')}>
        {!partnerships ? (
          <SectionState read={partnershipsRead} labels={stateLabels} />
        ) : !partnerships.data.length ? (
          <p className="mt-3">{t('empty')}</p>
        ) : (
          <ul className="mt-3 divide-y">
            {partnerships.data.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <span>
                  {p.counterpartyBusinessId.slice(0, 8)} · {p.status}
                  {(unread?.data.find((item) => item.partnershipId === p.id)?.count ?? 0) > 0
                    ? ` · ${st('unreadCount', { count: unread?.data.find((item) => item.partnershipId === p.id)?.count ?? 0 })}`
                    : ''}
                </span>
                <div className="flex gap-2">
                  {(hasCommercial || canManage) && <Link
                    className="rounded border px-3 py-2 text-sm"
                    href={`/dashboard/network/${p.id}`}
                  >
                    {t('openConversation')}
                  </Link>}
                  {canManage && <form action={terminateB2bPartnershipAction.bind(null, p.id)}>
                    <SubmitButton confirmMessage={nav('confirm')} className="rounded border border-red-300 px-3 py-2 text-sm">
                      {t('terminate')}
                    </SubmitButton>
                  </form>}
                </div>
              </li>
            ))}
          </ul>
        )}
        {partnerships && (partnershipOffset > 0 || partnerships.page.hasMore) && (
          <nav aria-label={t('partnerships')} className="mt-4 flex gap-3">
            {partnershipOffset > 0 && (
              <Link href={pageHref(filters ?? {}, 'partnershipOffset', Math.max(0, partnershipOffset - 20))}>
                {t('previousPage')}
              </Link>
            )}
            {partnerships.page.hasMore && (
              <Link href={pageHref(filters ?? {}, 'partnershipOffset', partnershipOffset + 20)}>
                {t('nextPage')}
              </Link>
            )}
          </nav>
        )}
      </SectionCard>
</>)}
      {view === 'notifications' && (<>
<SectionCard id="commercial-notifications" headingId="notifications-title" title={t('notifications')}>
        {!notifications ? (
          <SectionState read={notificationsRead} labels={stateLabels} />
        ) : !notifications.data.length ? (
          <p className="mt-3">{t('empty')}</p>
        ) : (
          <>
          <ul className="mt-3 divide-y">
            {notifications.data.map(({ notification, readAt }) => (
              <li key={notification.id} className="flex items-start justify-between gap-3 py-3">
                <div>
                  <h3 className="font-medium">{notification.subject}</h3>
                  <p className="text-sm text-neutral-600">{notification.body}</p>
                  {noticeDestination(notification.eventType) && (
                    <Link href={noticeDestination(notification.eventType)!} className="text-sm underline underline-offset-4">{engagementT('open')}</Link>
                  )}
                </div>
                {!readAt && (
                  <form action={markB2bNotificationReadAction.bind(null, notification.id)}>
                    <SubmitButton className="text-sm underline">{t('markRead')}</SubmitButton>
                  </form>
                )}
              </li>
            ))}
          </ul>
          {(notificationOffset > 0 || notifications.page.hasMore) && (
            <nav aria-label={t('notifications')} className="mt-4 flex gap-3">
              {notificationOffset > 0 && (
                <Link href={pageHref(filters ?? {}, 'notificationOffset', Math.max(0, notificationOffset - 20))}>
                  {t('previousPage')}
                </Link>
              )}
              {notifications.page.hasMore && (
                <Link href={pageHref(filters ?? {}, 'notificationOffset', notificationOffset + 20)}>
                  {t('nextPage')}
                </Link>
              )}
            </nav>
          )}
          </>
        )}
      </SectionCard>
</>)}
    </main>
  );
}

function RequestList({
  title,
  requests,
  direction,
  empty,
  actionLabels,
  confirmMessage,
  canManage,
  hasCommercial,
  pageOffset,
  hasMore,
  previousHref,
  nextHref,
}: {
  title: string;
  requests: Request[];
  direction: 'incoming' | 'outgoing';
  empty: ReactNode;
  actionLabels: (key: 'accept' | 'reject' | 'cancel' | 'empty' | 'previousPage' | 'nextPage') => string;
  confirmMessage: string;
  canManage: boolean;
  hasCommercial: boolean;
  pageOffset: number;
  hasMore: boolean;
  previousHref: string;
  nextHref: string;
}) {
  return (
    <SectionCard headingId={`request-list-${direction}-title`} title={title}>
      {!requests.length ? (
        typeof empty === 'string' ? <p className="mt-3">{empty}</p> : empty
      ) : (
        <ul className="mt-3 divide-y">
          {requests.map((request) => (
            <li key={request.id} className="py-3">
              <p className="font-medium">
                {request.status} · {request.id.slice(0, 8)}
              </p>
              <p className="mt-1 text-sm text-neutral-600">{request.reason}</p>
              {canManage && request.status === 'pending' && (
                <div className="mt-2 flex gap-2">
                  {(direction === 'incoming'
                    ? (hasCommercial && request.reason !== null ? (['accept', 'reject'] as const) : (['reject'] as const))
                    : (['cancel'] as const)
                  ).map((action) => (
                    <form key={action} action={b2bRequestAction.bind(null, action, request.id)}>
                      <SubmitButton {...(action === 'accept' ? {} : { confirmMessage })} className="rounded border px-3 py-2 text-sm">
                        {actionLabels(action)}
                      </SubmitButton>
                    </form>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {(pageOffset > 0 || hasMore) && (
        <nav aria-label={title} className="mt-4 flex gap-3">
          {pageOffset > 0 && <Link href={previousHref}>{actionLabels('previousPage')}</Link>}
          {hasMore && <Link href={nextHref}>{actionLabels('nextPage')}</Link>}
        </nav>
      )}
    </SectionCard>
  );
}

type StateLabels = {
  unavailable: string;
  retry: string;
  participation: string;
  participationCta: string;
  verification: string;
  verificationCta: string;
  plan: string;
  planCta: string;
};

/**
 * B2B-ACTIVATION-01 (01H): what a section shows when it has no data — the exact reason and the corrective action — so a refused or
 * failed read is never presented as an empty list.
 */
function SectionState({ read, labels }: { read: ReadResult<unknown>; labels: StateLabels }) {
  const [message, href, cta] =
    read.gate === 'B2B_VERIFICATION_REQUIRED'
      ? [labels.verification, '/dashboard/profile/verification', labels.verificationCta]
      : read.gate === 'ENTITLEMENT_REQUIRED'
        ? [labels.plan, '/dashboard/billing', labels.planCta]
        : read.gate
          ? [labels.participation, '#participation-readiness', labels.participationCta]
          : [labels.unavailable, '/dashboard/network', labels.retry];
  return (
    <p className="mt-3 text-neutral-600" role={read.unavailable ? 'alert' : undefined}>
      {message}{' '}
      <Link href={href} className="underline">
        {cta}
      </Link>
    </p>
  );
}
