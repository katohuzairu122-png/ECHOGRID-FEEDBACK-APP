/** NOTIFY-01B.2: bounded, contact-free registration attention feed. */
export interface RecentRegistrations {
  since: string;
  until: string;
  total: number;
  businesses: { id: string; name: string; createdAt: string }[];
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const date = (v: unknown): v is string => typeof v === 'string' && Number.isFinite(Date.parse(v));

export function parseRecentRegistrations(value: unknown): RecentRegistrations | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if (!date(v.since) || !date(v.until) || Date.parse(v.until) - Date.parse(v.since) !== 86_400_000 ||
      typeof v.total !== 'number' || !Number.isSafeInteger(v.total) || v.total < 0 ||
      !Array.isArray(v.businesses) || v.businesses.length !== Math.min(20, v.total)) return null;
  const businesses: RecentRegistrations['businesses'] = [];
  const seen = new Set<string>();
  for (const item of v.businesses as unknown[]) {
    if (!item || typeof item !== 'object') return null;
    const row = item as Record<string, unknown>;
    if (typeof row.id !== 'string' || !UUID.test(row.id) || seen.has(row.id) ||
        typeof row.name !== 'string' || !date(row.createdAt) ||
        Date.parse(row.createdAt) < Date.parse(v.since) || Date.parse(row.createdAt) > Date.parse(v.until)) return null;
    seen.add(row.id);
    businesses.push({ id: row.id, name: row.name, createdAt: row.createdAt });
  }
  return { since: v.since, until: v.until, total: v.total, businesses };
}
