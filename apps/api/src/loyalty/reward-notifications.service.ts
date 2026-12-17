import { sql } from 'drizzle-orm';
import { welcomeGiftLedgerId, WELCOME_GIFT_NOTE } from './welcome-gift-ledger';
import { z } from 'zod';
import type { Db } from '../db/client';
import { AppError } from '../lib/errors';
import type { CustomerRewardNotificationKind } from '../db/schema/customer-reward-notifications';

type Executor = Pick<Db, 'execute'>;
const NOT_FOUND = () => new AppError('Not found.', 404, 'NOT_FOUND');

/** How far back a sync looks for persisted events that have no notification yet (the retry window). Older events are never back-filled. */
export const SYNC_LOOKBACK_HOURS = 48;

/**
 * REWARD-NOTIFY-01: derive customer notifications from rows that are already committed (ledger, entitlements). Because every notification is
 * computed from a persisted source row and keyed by it, the function is idempotent: calling it twice, after a crash, from a retry, or from the
 * inbox self-heal inserts nothing new. It never throws, so a notification problem cannot fail, repeat or roll back the loyalty operation that
 * caused it. Rejected or failed operations leave no source row and therefore never produce a notification. Scoped to one customer, optionally one
 * business, and only through that customer's own loyalty accounts.
 */
export async function syncRewardNotifications(
  db: Executor,
  input: { customerId: string; businessId?: string | undefined; lookbackHours?: number | undefined },
): Promise<number> {
  const hours = input.lookbackHours ?? SYNC_LOOKBACK_HOURS;
  const biz = input.businessId ? sql`and la.business_id = ${input.businessId}::uuid` : sql``;
  try {
    const r = await db.execute(sql`
      with source as (
        select 'points_received' as kind, 'tx:' || t.id as dedupe_key, la.business_id, null::text as reward_name, t.points as points, t.created_at as occurred_at
          from loyalty_transactions t join loyalty_accounts la on la.id = t.loyalty_account_id
         where la.customer_id = ${input.customerId}::uuid ${biz}
           and (t.type in ('checkin','purchase','referral_bonus','birthday_bonus')
             or (t.type = 'adjustment' and t.notes = ${WELCOME_GIFT_NOTE} and t.id = ${welcomeGiftLedgerId(sql`la.id`)})) and t.points > 0
           and t.created_at >= now() - make_interval(hours => ${hours})
        union all
        select 'stamp_received', 'pe:' || pe.id, la.business_id, null::text, null::int, pe.created_at
          from loyalty_program_progress_events pe join loyalty_accounts la on la.id = pe.loyalty_account_id
         where la.customer_id = ${input.customerId}::uuid ${biz}
           and pe.kind = 'stamp' and pe.delta > 0
           and pe.created_at >= now() - make_interval(hours => ${hours})
        union all
        select 'reward_redeemed', 'tx:' || t.id || ':redeemed', la.business_id, r.name, null::int, t.redemption_confirmed_at
          from loyalty_transactions t join loyalty_accounts la on la.id = t.loyalty_account_id
          left join loyalty_rewards r on r.id = t.related_reward_id
         where la.customer_id = ${input.customerId}::uuid ${biz}
           and t.type = 'redemption' and t.redemption_confirmed_at is not null
           and t.redemption_confirmed_at >= now() - make_interval(hours => ${hours})
        union all
        select 'reward_received', 'ent:' || e.id || ':received', la.business_id, r.name, null::int, e.earned_at
          from loyalty_program_entitlements e join loyalty_accounts la on la.id = e.loyalty_account_id
          join loyalty_rewards r on r.id = e.reward_id
         where la.customer_id = ${input.customerId}::uuid ${biz}
           and e.earned_at >= now() - make_interval(hours => ${hours})
        union all
        select 'reward_redeemed', 'ent:' || e.id || ':redeemed', la.business_id, r.name, null::int, e.redeemed_at
          from loyalty_program_entitlements e join loyalty_accounts la on la.id = e.loyalty_account_id
          join loyalty_rewards r on r.id = e.reward_id
         where la.customer_id = ${input.customerId}::uuid ${biz}
           and e.status = 'redeemed' and e.redeemed_at is not null
           and e.redeemed_at >= now() - make_interval(hours => ${hours})
      )
      insert into customer_reward_notifications (customer_id, business_id, kind, dedupe_key, business_name, reward_name, points, occurred_at)
      select ${input.customerId}::uuid, s.business_id, s.kind, s.dedupe_key, b.name, s.reward_name, s.points, s.occurred_at
        from source s join businesses b on b.id = s.business_id
       where exists (select 1 from customers c where c.id = ${input.customerId}::uuid and c.anonymized_at is null and c.status = 'active')
      on conflict (customer_id, dedupe_key) do nothing
      returning 1`);
    return r.rows.length;
  } catch (err) {
    console.error('Reward notification sync failed:', err instanceof Error ? err.message : 'unknown');
    return 0;
  }
}

const encodeCursor = (t: string, id: string) => Buffer.from(JSON.stringify([t, id])).toString('base64url');
function decodeCursor(c: string | null | undefined): [string, string] | null {
  if (!c) return null;
  try {
    const v = JSON.parse(Buffer.from(c, 'base64url').toString('utf8')) as unknown;
    if (Array.isArray(v) && v.length === 2 && typeof v[0] === 'string' && typeof v[1] === 'string' && z.string().uuid().safeParse(v[1]).success && !Number.isNaN(Date.parse(v[0]))) return [v[0], v[1]];
  } catch { /* fall through */ }
  throw new AppError('Invalid cursor.', 400, 'VALIDATION_ERROR');
}

export type RewardNotificationDto = {
  id: string; kind: CustomerRewardNotificationKind; businessId: string; businessName: string;
  rewardName: string | null; points: number | null; occurredAt: string; read: boolean;
};

/** The customer's own inbox. Every statement is scoped to the authenticated customer id; there is no way to read another customer's rows. */
export class RewardNotificationsService {
  constructor(private readonly db: Executor) {}

  async list(me: string, opts: { limit?: number | undefined; cursor?: string | null | undefined; unreadOnly?: boolean | undefined } = {}) {
    await syncRewardNotifications(this.db, { customerId: me });
    const limit = Math.min(Math.max(opts.limit ?? 20, 1), 50);
    const cur = decodeCursor(opts.cursor);
    const r = await this.db.execute(sql`
      select n.id, n.kind, n.business_id, n.business_name, n.reward_name, n.points, n.occurred_at, n.read_at
        from customer_reward_notifications n
       where n.customer_id = ${me}::uuid ${opts.unreadOnly ? sql`and n.read_at is null` : sql``}
         ${cur ? sql`and (n.occurred_at, n.id) < (${cur[0]}::timestamptz, ${cur[1]}::uuid)` : sql``}
       order by n.occurred_at desc, n.id desc limit ${limit + 1}`);
    const rows = r.rows as Array<Record<string, unknown>>;
    const slice = rows.slice(0, limit);
    const last = slice.at(-1);
    return {
      items: slice.map((x): RewardNotificationDto => ({
        id: x.id as string, kind: x.kind as CustomerRewardNotificationKind, businessId: x.business_id as string, businessName: x.business_name as string,
        rewardName: (x.reward_name as string | null) ?? null, points: (x.points as number | null) ?? null,
        occurredAt: new Date(x.occurred_at as string).toISOString(), read: x.read_at != null,
      })),
      nextCursor: rows.length > limit && last ? encodeCursor(new Date(last.occurred_at as string).toISOString(), last.id as string) : null,
    };
  }

  async unreadCount(me: string): Promise<{ unread: number }> {
    await syncRewardNotifications(this.db, { customerId: me });
    const r = await this.db.execute(sql`select count(*)::int as n from customer_reward_notifications where customer_id = ${me}::uuid and read_at is null`);
    return { unread: Number((r.rows[0] as { n: number }).n) };
  }

  async markRead(me: string, id: string): Promise<{ read: true }> {
    if (!z.string().uuid().safeParse(id).success) throw NOT_FOUND();
    const r = await this.db.execute(sql`update customer_reward_notifications set read_at = coalesce(read_at, now()) where id = ${id}::uuid and customer_id = ${me}::uuid returning id`);
    if (r.rows.length === 0) throw NOT_FOUND();
    return { read: true };
  }

  async markAllRead(me: string): Promise<{ read: true }> {
    await this.db.execute(sql`update customer_reward_notifications set read_at = now() where customer_id = ${me}::uuid and read_at is null`);
    return { read: true };
  }
}
