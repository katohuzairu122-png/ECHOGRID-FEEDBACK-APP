import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/client';
import { AppError } from '../lib/errors';

type Executor = Pick<Database, 'execute'>;
const NOT_FOUND = () => new AppError('Not found.', 404, 'COMMUNITY_NOT_FOUND');
const uuid = (v: string) => { if (!z.string().uuid().safeParse(v).success) throw NOT_FOUND(); return v; };
const LOCALES = new Set(['en', 'es', 'fr', 'ar']);
const localeOf = (l?: string) => (l && LOCALES.has(l) ? l : 'en');

/**
 * COM-LIVE-13 loyalty journeys. A journey item is an authoritative Tentaship Badge award the customer chose to show. This class only READS awards (it has no
 * method that creates, edits or deletes an award, grants points or touches Shuffle or Drops) and writes only the customer's own share choice. Nothing is
 * shown automatically, and the projection carries the badge name, description and award date only: no evidence, counts, points, business or amounts.
 */
export class CommunityJourneysService {
  constructor(private readonly db: Executor) {}

  /** The customer's own awards, whether each is currently shared. */
  async listOwn(customerId: string, locale?: string) {
    const l = localeOf(locale);
    const r = await this.db.execute(sql`
      select a.id as award_id, coalesce(v.names ->> ${l}, v.names ->> 'en') as name, coalesce(v.descriptions ->> ${l}, v.descriptions ->> 'en') as description,
             a.awarded_at, (s.state = 'shared') as shared
        from tentaship_badge_awards a
        join tentaship_badge_definition_versions v on v.id = a.definition_version_id
        left join community_journey_shares s on s.badge_award_id = a.id
       where a.participant_type = 'customer' and a.customer_id = ${customerId}::uuid
       order by a.awarded_at desc limit 100`);
    return (r.rows as Array<Record<string, unknown>>).map((x) => ({
      awardId: x.award_id as string, name: x.name as string, description: (x.description as string | null) ?? null,
      awardedAt: new Date(x.awarded_at as string).toISOString(), shared: Boolean(x.shared),
    }));
  }

  /** Idempotent: sharing an already shared award is a no-op; a withdrawn share is reopened. Only the customer's own award qualifies. */
  async share(customerId: string, awardId: string): Promise<{ shared: true }> {
    const own = await this.db.execute(sql`select 1 from tentaship_badge_awards where id = ${uuid(awardId)}::uuid and participant_type = 'customer' and customer_id = ${customerId}::uuid`);
    if (own.rows.length === 0) throw NOT_FOUND(); // someone else's or unknown: indistinguishable
    await this.db.execute(sql`
      insert into community_journey_shares (customer_id, badge_award_id) values (${customerId}::uuid, ${awardId}::uuid)
      on conflict (badge_award_id) do update set state = 'shared', shared_at = now(), withdrawn_at = null where community_journey_shares.state = 'withdrawn'`);
    return { shared: true };
  }

  async withdraw(customerId: string, awardId: string): Promise<{ withdrawn: true }> {
    const r = await this.db.execute(sql`
      update community_journey_shares set state = 'withdrawn', withdrawn_at = now()
       where badge_award_id = ${uuid(awardId)}::uuid and customer_id = ${customerId}::uuid and state = 'shared' returning id`);
    if (r.rows.length === 0) throw NOT_FOUND();
    return { withdrawn: true };
  }

  /** What a viewer sees on a profile: only shared items, and only when that profile is visible to them (same rule as the profile itself). */
  async listForProfile(viewerId: string, customerId: string, locale?: string) {
    if (customerId !== uuid(customerId) || !viewerId) throw NOT_FOUND();
    if (customerId !== viewerId) {
      const vis = await this.db.execute(sql`
        select 1 from community_customer_profiles p join customers c on c.id = p.customer_id
         where p.customer_id = ${customerId}::uuid and p.discoverable
           and (c.anonymized_at is null and (c.status = 'active' or (c.status = 'suspended' and c.suspended_until is not null and c.suspended_until <= now())))
           and not exists (select 1 from community_customer_blocks bl where (bl.blocker_id = ${viewerId}::uuid and bl.blocked_id = p.customer_id) or (bl.blocker_id = p.customer_id and bl.blocked_id = ${viewerId}::uuid))`);
      if (vis.rows.length === 0) throw NOT_FOUND();
    }
    const l = localeOf(locale);
    const r = await this.db.execute(sql`
      select coalesce(v.names ->> ${l}, v.names ->> 'en') as name, coalesce(v.descriptions ->> ${l}, v.descriptions ->> 'en') as description, a.awarded_at
        from community_journey_shares s
        join tentaship_badge_awards a on a.id = s.badge_award_id
        join tentaship_badge_definition_versions v on v.id = a.definition_version_id
       where s.customer_id = ${customerId}::uuid and s.state = 'shared'
       order by a.awarded_at desc limit 50`);
    return (r.rows as Array<Record<string, unknown>>).map((x) => ({ name: x.name as string, description: (x.description as string | null) ?? null, awardedAt: new Date(x.awarded_at as string).toISOString() }));
  }
}
