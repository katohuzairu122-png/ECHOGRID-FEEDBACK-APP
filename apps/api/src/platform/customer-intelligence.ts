import { sql } from 'drizzle-orm';
import type { PlatformCustomerIntelligenceDto } from '@echo-grid-feedback/shared-types';
import type { Database } from '../db/client';

type Counted = { status: string; n: number };
const toMap = (rows: Counted[]) => Object.fromEntries(rows.map((r) => [r.status, Number(r.n)]));
const iso = (v: unknown) => (v ? new Date(v as string | Date).toISOString() : null);

/**
 * MASTER-02b: read-only account intelligence for the platform customer workspace. Aggregates only: statuses, counts and dates. It deliberately
 * selects no name, contact detail, message, credential, business identifier, points or balance, so nothing business-controlled can leak.
 */
export async function loadCustomerIntelligence(db: Database, customerId: string, opts: { includeActivity: boolean }): Promise<PlatformCustomerIntelligenceDto> {
  const q = async <T>(query: ReturnType<typeof sql>) => (await db.execute(query)).rows as T[];
  const [memberships, community, pilot, referred, referredBy, customer, visit] = await Promise.all([
    q<Counted>(sql`select status, count(*)::int as n from business_customer_memberships where customer_id = ${customerId}::uuid and deleted_at is null group by status`),
    q<{ status: string; joinedAt: Date }>(sql`select status, joined_at as "joinedAt" from community_memberships where customer_id = ${customerId}::uuid`),
    q<{ action: string }>(sql`select action from community_pilot_eligibility_events where customer_id = ${customerId}::uuid order by seq desc limit 1`),
    q<Counted>(sql`select status, count(*)::int as n from loyalty_accounts where referred_by_customer_id = ${customerId}::uuid and deleted_at is null group by status`),
    q<{ n: number }>(sql`select count(*)::int as n from loyalty_accounts where customer_id = ${customerId}::uuid and referred_by_customer_id is not null and deleted_at is null`),
    q<{ phoneVerifiedAt: Date | null }>(sql`select phone_verified_at as "phoneVerifiedAt" from customers where id = ${customerId}::uuid`),
    opts.includeActivity
      ? q<{ at: Date | null }>(sql`select max(last_visit_at) as at from loyalty_accounts where customer_id = ${customerId}::uuid and deleted_at is null`)
      : Promise.resolve([] as { at: Date | null }[]),
  ]);
  const byStatus = toMap(memberships);
  const referredByStatus = toMap(referred);
  const membership = community[0];
  const dto: PlatformCustomerIntelligenceDto = {
    phoneVerifiedAt: iso(customer[0]?.phoneVerifiedAt),
    memberships: { total: Object.values(byStatus).reduce((a, b) => a + b, 0), byStatus },
    community: {
      status: (membership?.status ?? 'none') as PlatformCustomerIntelligenceDto['community']['status'],
      joinedAt: iso(membership?.joinedAt),
      pilotEligible: pilot[0]?.action === 'grant',
    },
    referrals: {
      referredAccounts: Object.values(referredByStatus).reduce((a, b) => a + b, 0),
      byStatus: referredByStatus,
      referredByAnotherCustomer: Number(referredBy[0]?.n ?? 0) > 0,
    },
  };
  if (opts.includeActivity) dto.lastVisitAt = iso(visit[0]?.at);
  return dto;
}
