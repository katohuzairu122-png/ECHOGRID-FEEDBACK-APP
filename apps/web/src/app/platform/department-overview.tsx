import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { ApiError, apiFetch } from '@/lib/api-client';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';

/** PCC-07/08/09: shared presentation for the department overviews. Figures come only from the API's aggregate routes; an unreachable route shows "unavailable". */
export interface OverviewRow { key: string; value: number }
export interface OverviewGroup { key: string; rows: OverviewRow[]; href?: string; hrefLabelKey?: string }

const rows = (o: Record<string, number>, pairs: Array<[string, string]>): OverviewRow[] => pairs.map(([key, field]) => ({ key, value: Number(o[field] ?? 0) }));

export interface LoyaltyData {
  controls: { badges: boolean; shuffle: boolean; drops: boolean };
  communityPoints: Record<string, number>;
  b2b: Record<string, number>;
}
export interface PublishingData {
  networkPosts: Record<string, number>; customerPosts: Record<string, number>; customerMedia: Record<string, number>; reports: Record<string, number>; delegations: Record<string, number>;
}
export interface CommercialData {
  plans: Record<string, number>; subscriptions: Record<string, number>; byPlan: Array<{ key: string; name: string; subscriptions: number }>;
}

export function loyaltyGroups(d: LoyaltyData): OverviewGroup[] {
  return [
    { key: 'pointAccounts', rows: rows(d.communityPoints, [['active', 'accountsActive'], ['suspended', 'accountsSuspended']]) },
    { key: 'pointRules', rows: rows(d.communityPoints, [['active', 'rulesActive'], ['draftPaused', 'rulesDraftOrPaused']]) },
    { key: 'pointFlow', rows: rows(d.communityPoints, [['issued', 'issuedLast30Days'], ['redeemed', 'redeemedLast30Days'], ['adjustments', 'adjustmentsLast30Days']]) },
    { key: 'b2bParticipations', rows: rows(d.b2b, [['active', 'participationsActive'], ['suspended', 'participationsSuspended']]), href: '/platform/business-network', hrefLabelKey: 'businessNetwork' },
    { key: 'b2bPartnerships', rows: rows(d.b2b, [['active', 'partnershipsActive'], ['suspended', 'partnershipsSuspended']]), href: '/platform/business-network', hrefLabelKey: 'businessNetwork' },
    { key: 'b2bOpen', rows: rows(d.b2b, [['inquiries', 'openInquiries'], ['abuse', 'openAbuseReports']]), href: '/platform/business-network', hrefLabelKey: 'businessNetwork' },
  ];
}

export function publishingGroups(d: PublishingData): OverviewGroup[] {
  return [
    { key: 'networkPosts', rows: rows(d.networkPosts, [['published', 'published'], ['awaiting', 'awaitingReview']]), href: '/platform/network-moderation', hrefLabelKey: 'networkModeration' },
    { key: 'customerPosts', rows: rows(d.customerPosts, [['published', 'published'], ['pending', 'pending'], ['removed', 'removed']]) },
    { key: 'customerMedia', rows: rows(d.customerMedia, [['pending', 'pending'], ['approved', 'approved']]) },
    { key: 'reports', rows: rows(d.reports, [['community', 'openCommunity'], ['businessPosts', 'openBusinessPosts']]), href: '/platform/network-moderation/reports', hrefLabelKey: 'networkModeration' },
    { key: 'delegations', rows: rows(d.delegations, [['active', 'active'], ['suspended', 'suspended']]) },
  ];
}

export interface GovernanceData { cases: Record<string, number>; overrides: Record<string, number>; customerSanctionsLast30Days: Record<string, number>; legal: Record<string, number> }
export interface CommunicationsData { supportCases: Record<string, number>; supportAppeals: Record<string, number>; messagingPolicy: { newConversationsPerStaffPerHour: number; newConversationsPerBusinessPerHour: number } | null }
export interface AccessData { staff: Record<string, number>; ownerDesignated: boolean; activity: Record<string, number> }

export function governanceGroups(d: GovernanceData): OverviewGroup[] {
  return [
    { key: 'govCases', rows: rows(d.cases, [['open', 'open'], ['escalated', 'escalated'], ['underReview', 'underReview'], ['decided30', 'decidedLast30Days']]) },
    { key: 'govOverrides', rows: rows(d.overrides, [['requested', 'requested'], ['approved', 'approved'], ['executed30', 'executedLast30Days']]) },
    { key: 'sanctions', rows: rows(d.customerSanctionsLast30Days, [['warning', 'warning'], ['limit', 'limit'], ['suspend', 'suspend'], ['ban', 'ban'], ['lift', 'lift']]), href: '/platform/customers', hrefLabelKey: 'customers' },
    { key: 'legalDocs', rows: rows(d.legal, [['documents', 'documents']]), href: '/platform/legal', hrefLabelKey: 'legalAdmin' },
  ];
}

export function communicationsGroups(d: CommunicationsData): OverviewGroup[] {
  const groups: OverviewGroup[] = [
    { key: 'supportCases', rows: rows(d.supportCases, [['open', 'open'], ['triaged', 'triaged'], ['escalated', 'escalated'], ['resolved30', 'resolvedLast30Days']]) },
    { key: 'supportAppeals', rows: rows(d.supportAppeals, [['submitted', 'submitted'], ['reviewRequired', 'reviewRequired']]) },
  ];
  if (d.messagingPolicy) groups.push({ key: 'messagingLimits', rows: [{ key: 'perStaff', value: d.messagingPolicy.newConversationsPerStaffPerHour }, { key: 'perBusiness', value: d.messagingPolicy.newConversationsPerBusinessPerHour }] });
  return groups;
}

export function accessGroups(d: AccessData): OverviewGroup[] {
  return [
    { key: 'staff', rows: rows(d.staff, [['admins', 'admin'], ['supportStaff', 'support'], ['billingStaff', 'billing'], ['inactiveStaff', 'suspended']]) },
    { key: 'activity', rows: rows(d.activity, [['audit24', 'auditEventsLast24Hours'], ['audit7', 'auditEventsLast7Days'], ['staffActions7', 'staffActionsLast7Days']]), href: '/platform/audit-log', hrefLabelKey: 'auditLog' },
  ];
}

export interface OperationsData { environment: string; release: string | null; alertDeliveryConfigured: boolean; jobs: Record<string, number>; payments: Record<string, number> }
export interface ConfigurationData { environment: string; controls: Array<{ key: string; enabled: boolean }> }

export function operationsGroups(d: OperationsData): OverviewGroup[] {
  return [
    { key: 'jobs', rows: rows(d.jobs, [['mediaFailed7', 'mediaFailedLast7Days'], ['mediaStalled', 'mediaStalled'], ['deliveriesFailed24', 'shuffleDeliveriesFailedLast24Hours']]) },
    { key: 'payments', rows: rows(d.payments, [['conflicts', 'providerEventConflicts'], ['conflicts7', 'providerEventConflictsLast7Days']]) },
  ];
}

export function commercialGroups(d: CommercialData): OverviewGroup[] {
  return [
    { key: 'plans', rows: rows(d.plans, [['active', 'active'], ['inactive', 'inactive']]), href: '/platform/billing/plans', hrefLabelKey: 'billing' },
    { key: 'subscriptions', rows: rows(d.subscriptions, [['active', 'active'], ['trialing', 'trialing'], ['attention', 'attention'], ['canceled', 'canceled'], ['canceling', 'cancelingAtPeriodEnd']]), href: '/platform/billing', hrefLabelKey: 'billing' },
  ];
}

export async function loadOverview<T>(path: string): Promise<T | null> {
  try {
    return await apiFetch<T>(`/platform/command-centre/${path}`, { cache: 'no-store' });
  } catch (error) {
    rethrowControlFlow(error);
    if (!(error instanceof ApiError)) throw error;
    return null;
  }
}

export async function OverviewPage({ titleKey, groups, children }: { titleKey: 'loyalty' | 'publishing' | 'commercial' | 'enforcement' | 'communications' | 'access' | 'operations' | 'configuration'; groups: OverviewGroup[] | null; children?: React.ReactNode }) {
  const [tw, t, tn, tc] = await Promise.all([
    getTranslations('platform.console.workspaces'), getTranslations('platform.console.overview'), getTranslations('platform.nav'), getTranslations('platform.console.cc'),
  ]);
  return (
    <div className="flex flex-col gap-6" data-testid={`overview-${titleKey}`}>
      <div>
        <h1 className="text-2xl font-semibold text-neutral-900">{tw(titleKey)}</h1>
        <p className="text-sm text-neutral-600">{t('note')}</p>
      </div>
      {groups === null ? (
        <p role="status" className="text-sm text-neutral-600" data-testid="overview-unavailable">{tc('unavailable')}</p>
      ) : (
        <>
          {children}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {groups.map((g) => (
              <Card key={g.key} data-testid={`group-${g.key}`}>
                <CardHeader><CardTitle>{t(g.key as 'plans')}</CardTitle></CardHeader>
                <CardContent className="flex flex-col gap-2 text-sm">
                  {g.rows.map((r) => (
                    <p key={r.key} className="flex justify-between gap-3"><span className="text-neutral-600">{t(r.key as 'active')}</span><span className="font-semibold text-neutral-900">{r.value}</span></p>
                  ))}
                  {g.href ? <Link href={g.href} className="mt-1 text-sm font-medium text-brand-700 hover:underline">{tn(g.hrefLabelKey as 'billing')}</Link> : null}
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export async function ControlsCard({ controls }: { controls: LoyaltyData['controls'] }) {
  const [t, tb, ts] = await Promise.all([getTranslations('platform.console.overview'), getTranslations('common.tentashipBadges'), getTranslations('common.tentashipCampaign')]);
  const items: Array<[string, string, boolean]> = [['badges', tb('title'), controls.badges], ['shuffle', ts('title'), controls.shuffle], ['drops', t('drops'), controls.drops]];
  return (
    <Card data-testid="group-controls">
      <CardHeader><CardTitle>{t('controls')}</CardTitle><CardDescription>{t('note')}</CardDescription></CardHeader>
      <CardContent className="flex flex-wrap gap-3 text-sm">
        {items.map(([key, label, on]) => (
          <span key={key} className="flex items-center gap-2" data-testid={`control-${key}`}>{label}<Badge variant={on ? 'success' : 'neutral'}>{on ? t('on') : t('off')}</Badge></span>
        ))}
      </CardContent>
    </Card>
  );
}

export async function OwnerCard({ designated }: { designated: boolean }) {
  const t = await getTranslations('platform.console.overview');
  return (
    <Card data-testid="owner-designation"><CardContent className="pt-4 text-sm"><Badge variant={designated ? 'success' : 'warning'}>{designated ? t('ownerDesignated') : t('ownerNotDesignated')}</Badge></CardContent></Card>
  );
}

export async function StatusCard({ data }: { data: OperationsData }) {
  const t = await getTranslations('platform.console.overview');
  const lines: Array<[string, string]> = [
    [t('environment'), data.environment], [t('release'), data.release ?? t('releaseUnknown')], [t('database'), t('reachable')],
    [t('alertDelivery'), data.alertDeliveryConfigured ? t('configured') : t('notConfigured')],
  ];
  return (
    <Card data-testid="operations-status"><CardContent className="grid grid-cols-2 gap-3 pt-4 text-sm sm:grid-cols-4">
      {lines.map(([label, value]) => (<div key={label}><p className="text-xs font-medium text-neutral-500">{label}</p><p className="text-neutral-900">{value}</p></div>))}
    </CardContent></Card>
  );
}

export async function ControlsList({ data }: { data: ConfigurationData }) {
  const t = await getTranslations('platform.console.overview');
  return (
    <Card data-testid="configuration-controls">
      <CardHeader><CardTitle>{t('controls')}</CardTitle><CardDescription>{t('controlsNote')}</CardDescription></CardHeader>
      <CardContent>
        {data.controls.length === 0 ? <p className="text-sm text-neutral-600">{t('noControls')}</p> : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {data.controls.map((c) => (
              <li key={c.key} className="flex items-center justify-between gap-3 text-sm" data-testid={`config-${c.key}`}>
                <code className="break-all text-xs text-neutral-700">{c.key}</code><Badge variant={c.enabled ? 'success' : 'neutral'}>{c.enabled ? t('on') : t('off')}</Badge>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
