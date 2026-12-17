export interface MemberEnrollmentAttention {
  businessId: string;
  since: string;
  until: string;
  total: number;
  canMessage: boolean;
  canGift?: boolean;
  members: { id: string; customerId: string; name: string | null; occurredAt: string; giftPoints?: number | null }[];
}
const uuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const date = (v: unknown): v is string => typeof v === 'string' && Number.isFinite(Date.parse(v));

export function parseMemberEnrollmentAttention(input: unknown, businessId: string): MemberEnrollmentAttention | null {
  if (!input || typeof input !== 'object') return null;
  const v = input as Record<string, unknown>;
  if (!uuid(businessId) || v.businessId !== businessId || !date(v.since) || !date(v.until) ||
      Date.parse(v.until) - Date.parse(v.since) !== 86_400_000 || typeof v.total !== 'number' ||
      !Number.isSafeInteger(v.total) || v.total < 0 || typeof v.canMessage !== 'boolean' || (v.canGift !== undefined && typeof v.canGift !== 'boolean') ||
      !Array.isArray(v.members) || v.members.length !== Math.min(v.total, 20)) return null;
  const members: MemberEnrollmentAttention['members'] = [];
  const seen = new Set<string>();
  for (const item of v.members as unknown[]) {
    if (!item || typeof item !== 'object') return null;
    const row = item as Record<string, unknown>;
    if (!uuid(row.id) || !uuid(row.customerId) || seen.has(row.customerId) ||
        !(row.name === null || typeof row.name === 'string') || (row.giftPoints !== undefined && row.giftPoints !== null && (typeof row.giftPoints !== 'number' || !Number.isSafeInteger(row.giftPoints) || row.giftPoints < 1)) || !date(row.occurredAt) ||
        Date.parse(row.occurredAt) < Date.parse(v.since) || Date.parse(row.occurredAt) > Date.parse(v.until)) return null;
    seen.add(row.customerId);
    members.push({ id: row.id, customerId: row.customerId, name: row.name, occurredAt: row.occurredAt, ...(row.giftPoints !== undefined ? { giftPoints: row.giftPoints as number | null } : {}) });
  }
  return { businessId, since: v.since, until: v.until, total: v.total, canMessage: v.canMessage, ...(typeof v.canGift === 'boolean' ? { canGift: v.canGift } : {}), members };
}
