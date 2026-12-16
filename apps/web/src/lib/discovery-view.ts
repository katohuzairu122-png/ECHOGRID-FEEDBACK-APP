/**
 * TSH-OD-02 R05/R06: pure view contracts and strict parsers for the redesigned Tentaship Shuffle (non-prize business discovery). Everything the API
 * returns is validated before it reaches a component; unknown or oversized values are rejected instead of rendered.
 */
export const DISCOVERY_CUSTOMER_MODES = ['business', 'local', 'interest', 'network'] as const;
export type DiscoveryCustomerMode = (typeof DISCOVERY_CUSTOMER_MODES)[number];
/** Reasons the customer is told about. DIVERSITY_ADJUSTED and RECENTLY_SHOWN are ranking internals and are never displayed. */
export const DISCOVERY_VISIBLE_REASONS = ['CATEGORY_MATCH', 'LOCAL_CITY', 'LOCAL_COUNTRY', 'RELATIONSHIP', 'NEWCOMER', 'EXPLORE'] as const;
export type DiscoveryVisibleReason = (typeof DISCOVERY_VISIBLE_REASONS)[number];
export const DISCOVERY_PROBLEM_CODES = ['BUSINESS_NOT_ACTIVE', 'PROFILE_NOT_PUBLISHED', 'CATEGORY_MISSING'] as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HANDLE = /^[A-Za-z0-9_-]{22}$/;
const str = (v: unknown, max: number): string => (typeof v === 'string' && v.length <= max ? v : '');

export type DiscoveryItem = { exposureId: string | null; profileHandle: string; displayName: string; summary: string | null; categoryName: string | null; reasons: DiscoveryVisibleReason[] };
export type DiscoveryPreferences = { countryCode: string | null; city: string | null; region: string | null; interestCategoryIds: string[] };
export type DiscoveryCategory = { id: string; name: string };
export type DiscoveryParticipation = {
  status: 'participating' | 'withdrawn' | 'not_participating'; eligible: boolean; problems: string[];
  consentedAt: string | null; currentDisclosureVersion: string;
};

export function parseDiscoveryItems(raw: unknown): DiscoveryItem[] {
  const items = (raw as { items?: unknown[] } | null)?.items;
  if (!Array.isArray(items) || items.length > 24) throw new Error('Invalid discovery feed');
  return items.map((x) => {
    const n = x as Record<string, unknown>;
    if (typeof n.profileHandle !== 'string' || !HANDLE.test(n.profileHandle)) throw new Error('Invalid discovery item');
    const exposureId = typeof n.exposureId === 'string' && UUID.test(n.exposureId) ? n.exposureId : null;
    const reasons = (Array.isArray(n.reasons) ? n.reasons : []).filter((r): r is DiscoveryVisibleReason => (DISCOVERY_VISIBLE_REASONS as readonly unknown[]).includes(r));
    return {
      exposureId, profileHandle: n.profileHandle, displayName: str(n.displayName, 120), summary: typeof n.summary === 'string' ? str(n.summary, 400) : null,
      categoryName: typeof n.categoryName === 'string' ? str(n.categoryName, 120) : null, reasons: [...new Set(reasons)].slice(0, 3),
    };
  }).filter((i) => i.displayName !== '');
}

export function parseDiscoveryPreferences(raw: unknown): DiscoveryPreferences {
  const r = raw as Record<string, unknown> | null;
  if (!r) throw new Error('Invalid preferences');
  const opt = (v: unknown, max: number) => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : null);
  return {
    countryCode: typeof r.countryCode === 'string' && /^[A-Z]{2}$/.test(r.countryCode) ? r.countryCode : null,
    city: opt(r.city, 80), region: opt(r.region, 80),
    interestCategoryIds: (Array.isArray(r.interestCategoryIds) ? r.interestCategoryIds : []).filter((i): i is string => typeof i === 'string' && UUID.test(i)).slice(0, 12),
  };
}

export function parseDiscoveryCategories(raw: unknown): DiscoveryCategory[] {
  const c = (raw as { categories?: unknown[] } | null)?.categories;
  if (!Array.isArray(c) || c.length > 500) throw new Error('Invalid categories');
  return c.flatMap((x) => { const n = x as Record<string, unknown>; return typeof n.id === 'string' && UUID.test(n.id) && str(n.name, 120) ? [{ id: n.id, name: str(n.name, 120) }] : []; });
}

export function parseDiscoveryParticipation(raw: unknown): DiscoveryParticipation {
  const r = raw as Record<string, unknown> | null;
  if (!r || !['participating', 'withdrawn', 'not_participating'].includes(String(r.status))) throw new Error('Invalid participation');
  return {
    status: r.status as DiscoveryParticipation['status'], eligible: r.eligible === true,
    problems: (Array.isArray(r.problems) ? r.problems : []).filter((p): p is string => (DISCOVERY_PROBLEM_CODES as readonly unknown[]).includes(p)),
    consentedAt: typeof r.consentedAt === 'string' ? str(r.consentedAt, 40) || null : null, currentDisclosureVersion: str(r.currentDisclosureVersion, 64),
  };
}

export const normalizeDiscoveryMode = (v: unknown): DiscoveryCustomerMode => ((DISCOVERY_CUSTOMER_MODES as readonly unknown[]).includes(v) ? (v as DiscoveryCustomerMode) : 'business');
