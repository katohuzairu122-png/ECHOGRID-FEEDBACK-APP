import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/client';
import { AppError } from '../lib/errors';
import { COMMUNITY_NOTIFICATION_KINDS, type CommunityNotificationKind } from '../db/schema/community-notifications';

type Executor = Pick<Database, 'execute'>;
const NOT_FOUND = () => new AppError('Not found.', 404, 'NOT_FOUND');

export const OPT_OUT_KINDS = COMMUNITY_NOTIFICATION_KINDS.filter((k) => k !== 'moderation_outcome');
export const preferenceSchema = z.object({ enabled: z.boolean() }).strict();

export type NotificationSpec = {
  recipientId: string;
  kind: CommunityNotificationKind;
  actorId?: string | null;
  subjectKind?: 'post' | 'comment' | 'review' | 'media';
  subjectHandle?: string;
  outcome?: 'approved' | 'rejected' | 'removed';
  dedupeKey: string;
};

/**
 * Best-effort emit: never throws, so a notification problem can never fail the action that caused it. Enforced in one SQL statement: the recipient must be
 * an active customer, never the actor, no block in either direction, and the recipient's opt-out for the kind is honoured (moderation outcomes cannot be opted out). GCLAP-01E: every other kind also needs the customer's global `community_activity` switch, which is off by default.
 */
export async function emitCommunityNotification(db: Executor, s: NotificationSpec): Promise<void> {
  try {
    await db.execute(sql`
      insert into community_notifications (recipient_id, actor_id, kind, subject_kind, subject_handle, outcome, dedupe_key)
      select ${s.recipientId}::uuid, ${s.actorId ?? null}::uuid, ${s.kind}, ${s.subjectKind ?? null}, ${s.subjectHandle ?? null}, ${s.outcome ?? null}, ${s.dedupeKey}
       where exists (select 1 from customers c where c.id = ${s.recipientId}::uuid and c.anonymized_at is null and c.status = 'active')
         and (${s.actorId ?? null}::uuid is null or (${s.actorId ?? null}::uuid <> ${s.recipientId}::uuid and not exists (
              select 1 from community_customer_blocks b
               where (b.blocker_id = ${s.recipientId}::uuid and b.blocked_id = ${s.actorId ?? null}::uuid) or (b.blocker_id = ${s.actorId ?? null}::uuid and b.blocked_id = ${s.recipientId}::uuid))))
         and (${s.kind} = 'moderation_outcome' or exists (
              select 1 from customer_notification_categories g where g.customer_id = ${s.recipientId}::uuid and g.category = 'community_activity' and g.enabled = true))
         and (${s.kind} = 'moderation_outcome' or not exists (
              select 1 from community_notification_preferences p where p.customer_id = ${s.recipientId}::uuid and p.kind = ${s.kind} and p.enabled = false))
      on conflict (recipient_id, dedupe_key) do nothing`);
  } catch {
    /* intentionally swallowed: see doc comment */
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

export type NotificationDto = {
  id: string; kind: CommunityNotificationKind; actorId: string | null; actorName: string | null;
  subjectKind: string | null; subjectHandle: string | null; outcome: string | null; read: boolean; createdAt: string;
};

/**
 * COM-LIVE-24 inbox. A notification whose actor is blocked (either direction) is hidden at read time, so a block applied after the fact also silences it.
 * Everything is scoped to the authenticated customer; there is no way to read another customer's inbox.
 */
export class CommunityNotificationsService {
  constructor(private readonly db: Executor) {}

  private visible(me: string) {
    return sql`n.recipient_id = ${me}::uuid and (n.actor_id is null or not exists (
      select 1 from community_customer_blocks b where (b.blocker_id = ${me}::uuid and b.blocked_id = n.actor_id) or (b.blocker_id = n.actor_id and b.blocked_id = ${me}::uuid)))`;
  }

  async list(me: string, opts: { limit?: number | undefined; cursor?: string | null | undefined; unreadOnly?: boolean | undefined } = {}) {
    const limit = Math.min(Math.max(opts.limit ?? 20, 1), 50);
    const cur = decodeCursor(opts.cursor);
    const r = await this.db.execute(sql`
      select n.id, n.kind, n.actor_id, pf.display_name, n.subject_kind, n.subject_handle, n.outcome, n.read_at, n.created_at
        from community_notifications n left join community_customer_profiles pf on pf.customer_id = n.actor_id
       where ${this.visible(me)} ${opts.unreadOnly ? sql`and n.read_at is null` : sql``}
         ${cur ? sql`and (n.created_at, n.id) < (${cur[0]}::timestamptz, ${cur[1]}::uuid)` : sql``}
       order by n.created_at desc, n.id desc limit ${limit + 1}`);
    const rows = r.rows as Array<Record<string, unknown>>;
    const slice = rows.slice(0, limit);
    const last = slice.at(-1);
    return {
      items: slice.map((x): NotificationDto => ({
        id: x.id as string, kind: x.kind as CommunityNotificationKind, actorId: (x.actor_id as string | null) ?? null, actorName: (x.display_name as string | null) ?? null,
        subjectKind: (x.subject_kind as string | null) ?? null, subjectHandle: (x.subject_handle as string | null) ?? null, outcome: (x.outcome as string | null) ?? null,
        read: x.read_at != null, createdAt: new Date(x.created_at as string).toISOString(),
      })),
      nextCursor: rows.length > limit && last ? encodeCursor(new Date(last.created_at as string).toISOString(), last.id as string) : null,
    };
  }

  async unreadCount(me: string): Promise<{ unread: number }> {
    const r = await this.db.execute(sql`select count(*)::int as n from community_notifications n where ${this.visible(me)} and n.read_at is null`);
    return { unread: Number((r.rows[0] as { n: number }).n) };
  }

  async markRead(me: string, id: string): Promise<{ read: true }> {
    if (!z.string().uuid().safeParse(id).success) throw NOT_FOUND();
    const r = await this.db.execute(sql`update community_notifications set read_at = coalesce(read_at, now()) where id = ${id}::uuid and recipient_id = ${me}::uuid returning id`);
    if (r.rows.length === 0) throw NOT_FOUND();
    return { read: true };
  }

  async markAllRead(me: string): Promise<{ read: true }> {
    await this.db.execute(sql`update community_notifications set read_at = now() where recipient_id = ${me}::uuid and read_at is null`);
    return { read: true };
  }

  async preferences(me: string): Promise<{ preferences: Array<{ kind: string; enabled: boolean; locked: boolean }> }> {
    const r = await this.db.execute(sql`select kind, enabled from community_notification_preferences where customer_id = ${me}::uuid`);
    const set = new Map((r.rows as Array<{ kind: string; enabled: boolean }>).map((x) => [x.kind, x.enabled]));
    return { preferences: COMMUNITY_NOTIFICATION_KINDS.map((k) => ({ kind: k, enabled: k === 'moderation_outcome' ? true : (set.get(k) ?? true), locked: k === 'moderation_outcome' })) };
  }

  async setPreference(me: string, kind: string, input: z.infer<typeof preferenceSchema>): Promise<{ kind: string; enabled: boolean }> {
    if (!(OPT_OUT_KINDS as readonly string[]).includes(kind)) throw NOT_FOUND();
    const p = preferenceSchema.parse(input);
    await this.db.execute(sql`
      insert into community_notification_preferences (customer_id, kind, enabled) values (${me}::uuid, ${kind}, ${p.enabled})
      on conflict (customer_id, kind) do update set enabled = excluded.enabled, updated_at = now()`);
    return { kind, enabled: p.enabled };
  }
}
