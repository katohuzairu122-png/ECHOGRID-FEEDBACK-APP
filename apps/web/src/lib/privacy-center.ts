/**
 * LEGAL-CENTER-01H: web model for the customer's Privacy and Consent Preferences. Pure and framework-free. The web decides nothing: it renders
 * what the API returns and any unexpected payload is "unavailable" (never a half-rendered or optimistic page).
 */
export type PrefState = 'none' | 'granted' | 'withdrawn';
export type HistoryEntry = {
  id: string; category: string; purpose: string; channel: string | null; businessName: string | null; status: 'active' | 'withdrawn' | 'expired' | 'used';
  documentTitle: string | null; versionNo: number | null; versionLabel: string; decidedAt: string; endedAt: string | null;
  action: 'preference' | 'loyalty_withdraw' | 'community_hub' | 'business_marketing' | 'none';
};
export type PrivacyRequestRow = { ref: string; kind: string; state: 'received' | 'in_progress' | 'completed' | 'declined' | 'cancelled'; createdAt: string; closedAt: string | null };
export type PrivacyCenterData = {
  required: { terms: HistoryEntry | null; privacy: HistoryEntry | null };
  optional: { platformMarketing: { state: PrefState; since: string | null } };
  communication: { businessMarketingAvailable: boolean; businessMarketing: Array<{ businessId: string; name: string; channel: string; state: 'granted' | 'withdrawn'; since: string }> };
  community: { membershipActive: boolean; discoverable: boolean | null };
  loyalty: Array<{ id: string; businessName: string | null; since: string }>;
  requests: PrivacyRequestRow[];
  history: HistoryEntry[];
};

export const PRIVACY_REQUEST_KINDS = ['access', 'correction', 'portability', 'objection', 'restriction'] as const;
export const REQUEST_STATES = ['received', 'in_progress', 'completed', 'declined', 'cancelled'] as const;
const HISTORY_STATUSES = ['active', 'withdrawn', 'expired', 'used'];
const PREF_STATES = ['none', 'granted', 'withdrawn'];
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isEntry = (v: unknown): v is HistoryEntry => isObj(v) && typeof v.id === 'string' && typeof v.purpose === 'string' && HISTORY_STATUSES.includes(v.status as string) && typeof v.decidedAt === 'string';

export function readPrivacyCenter(value: unknown): PrivacyCenterData | null {
  if (!isObj(value)) return null;
  const { required, optional, communication, community, loyalty, requests, history } = value;
  if (!isObj(required) || !isObj(optional) || !isObj(communication) || !isObj(community) || !Array.isArray(loyalty) || !Array.isArray(requests) || !Array.isArray(history)) return null;
  const pm = isObj(optional.platformMarketing) ? optional.platformMarketing : null;
  if (!pm || !PREF_STATES.includes(pm.state as string)) return null;
  if (typeof communication.businessMarketingAvailable !== 'boolean' || !Array.isArray(communication.businessMarketing)) return null;
  if (typeof community.membershipActive !== 'boolean' || (community.discoverable !== null && typeof community.discoverable !== 'boolean')) return null;
  for (const e of [required.terms, required.privacy]) if (e !== null && !isEntry(e)) return null;
  if (!history.every(isEntry)) return null;
  if (!requests.every((r) => isObj(r) && typeof r.ref === 'string' && REQUEST_STATES.includes(r.state as never) && typeof r.kind === 'string')) return null;
  if (!loyalty.every((l) => isObj(l) && typeof l.id === 'string')) return null;
  if (!communication.businessMarketing.every((m) => isObj(m) && typeof m.businessId === 'string' && typeof m.channel === 'string' && (m.state === 'granted' || m.state === 'withdrawn'))) return null;
  return value as unknown as PrivacyCenterData;
}

/** Web mirror of the API gate. Off unless exactly "true"; the API enforces regardless. When off the Privacy tab is exactly what it was. */
export const isPrivacyCenterWebEnabled = (): boolean => process.env.PRIVACY_CENTER_ENABLED === 'true';

export const formatDay = (iso: string | null | undefined): string => (iso ? iso.slice(0, 10) : '');
