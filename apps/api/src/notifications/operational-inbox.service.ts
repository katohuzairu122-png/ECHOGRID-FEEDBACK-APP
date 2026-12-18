import { sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { AppError } from '../lib/errors';

export const PLATFORM_INBOX_KINDS = ['business_registered','verification_submitted','report_submitted','incident_reported','appeal_submitted'] as const;
export const BUSINESS_INBOX_KINDS = ['member_joined'] as const;
export type OperationalKind = typeof PLATFORM_INBOX_KINDS[number] | typeof BUSINESS_INBOX_KINDS[number];
export type InboxScope = { userId: string; businessId?: string };
type Executor = Pick<Db, 'execute'>;

const keyOf = (scope: InboxScope) => scope.businessId?.toLowerCase() ?? 'platform';
const kindsOf = (scope: InboxScope): readonly OperationalKind[] => scope.businessId ? BUSINESS_INBOX_KINDS : PLATFORM_INBOX_KINDS;

/** Read models, not a second event log. Eligibility is rechecked at read AND mutation time.
 * In particular, erased or no-longer-active membership events never reveal a customer's name.
 * No new persistent copy of personal information is created. */
function source(scope: InboxScope) {
  if (scope.businessId) return sql`
    SELECT 'member_joined'::text AS kind, e.id AS source_id, e.business_id, coalesce(c.display_name,c.full_name) AS name, e.occurred_at, a.id AS account_id
      FROM customer_onboarding_events e
      JOIN business_customer_memberships m ON m.id=e.membership_id AND m.business_id=e.business_id AND m.customer_id=e.customer_id
      JOIN customers c ON c.id=m.customer_id
      JOIN businesses b ON b.id=e.business_id
      LEFT JOIN loyalty_accounts a ON a.membership_id=m.id AND a.business_id=m.business_id AND a.customer_id=m.customer_id AND NOT a.is_deleted
     WHERE e.business_id=${scope.businessId}::uuid AND NOT e.is_rejoin AND e.erased_at IS NULL
       AND m.status='active' AND NOT m.is_deleted AND c.status='active' AND NOT c.is_deleted
       AND c.anonymized_at IS NULL AND NOT b.is_deleted AND e.occurred_at<=now()`;
  return sql`
    SELECT 'business_registered'::text AS kind, b.id AS source_id, b.id AS business_id, b.name, b.created_at AS occurred_at, NULL::uuid AS account_id
      FROM businesses b WHERE NOT b.is_deleted AND b.created_by IS NOT NULL AND b.created_at<=now()
    UNION ALL
    SELECT 'verification_submitted'::text, e.id, e.business_id, b.name, e.created_at, NULL::uuid
      FROM business_verification_events e JOIN businesses b ON b.id=e.business_id
     WHERE e.decision='submit' AND e.actor_kind='business' AND NOT b.is_deleted AND e.created_at<=now()
    UNION ALL
    -- MASTER-08: reports and appeals awaiting administrative review. Never the reporter or the report text: only the category (reports) or the appeal id.
    SELECT CASE WHEN q.category='OPERATIONAL_INCIDENT' THEN 'incident_reported' ELSE 'report_submitted' END, q.id, NULL::uuid, q.category, q.created_at, NULL::uuid
      FROM quality_reports q WHERE q.status IN ('SUBMITTED','REOPENED') AND q.created_at<=now()
    UNION ALL
    SELECT 'appeal_submitted'::text, a.id, NULL::uuid, NULL::text, a.submitted_at, NULL::uuid
      FROM customer_sanction_appeals a WHERE a.status='submitted' AND a.submitted_at<=now()`;
}
function visible(scope: InboxScope) {
  return sql`WITH source AS (${source(scope)}), visible AS (
    SELECT s.*, r.read_at FROM source s
      LEFT JOIN operational_inbox_reads r ON r.user_id=${scope.userId}::uuid AND r.scope_key=${keyOf(scope)}
        AND r.kind=s.kind AND r.source_id=s.source_id
      LEFT JOIN operational_inbox_preferences p ON p.user_id=${scope.userId}::uuid AND p.scope_key=${keyOf(scope)} AND p.kind=s.kind
      WHERE coalesce(p.enabled,true)
  )`;
}
type ItemRow = { kind: OperationalKind; source_id: string; business_id: string; name: string | null; occurred_at: string; read_at: string | null; account_id: string | null };

export class OperationalInboxService {
  constructor(private readonly db: Executor) {}

  async list(scope: InboxScope, opts: { unreadOnly: boolean; limit: number; offset: number }) {
    const r = await this.db.execute(sql`${visible(scope)}
      SELECT (SELECT count(*)::int FROM visible WHERE read_at IS NULL) AS unread,
        (SELECT coalesce(jsonb_agg(to_jsonb(page) ORDER BY occurred_at DESC, kind, source_id DESC),'[]'::jsonb)
          FROM (SELECT * FROM visible ${opts.unreadOnly ? sql`WHERE read_at IS NULL` : sql``}
                ORDER BY occurred_at DESC, kind, source_id DESC LIMIT ${opts.limit+1} OFFSET ${opts.offset}) page) AS items`);
    const row = r.rows[0] as { unread: number; items: ItemRow[] };
    const preferences = await this.db.execute(sql`SELECT kind, enabled FROM operational_inbox_preferences
      WHERE user_id=${scope.userId}::uuid AND scope_key=${keyOf(scope)}`);
    const flags = new Map(preferences.rows.map(x => [x.kind, x.enabled]));
    return {
      unread: row.unread, more: row.items.length > opts.limit,
      items: row.items.slice(0,opts.limit).map(x => ({
        kind:x.kind, sourceId:x.source_id, businessId:x.business_id, name:x.name,
        occurredAt:new Date(x.occurred_at).toISOString(), read:x.read_at!==null, accountId:x.account_id,
      })),
      preferences: kindsOf(scope).map(kind => ({ kind, enabled: flags.get(kind)!==false })),
    };
  }

  async unreadCount(scope: InboxScope) {
    const r = await this.db.execute(sql`${visible(scope)} SELECT count(*)::int AS unread FROM visible WHERE read_at IS NULL`);
    return { unread: Number(r.rows[0]!.unread) };
  }

  async mark(scope: InboxScope, kind: OperationalKind, sourceId: string, read: boolean) {
    if (!kindsOf(scope).includes(kind)) throw new AppError('Not found.',404,'NOT_FOUND');
    // A single statement verifies the source and writes the caller's state. Read retries preserve the first read timestamp.
    const r = await this.db.execute(sql`${visible(scope)}
      INSERT INTO operational_inbox_reads (user_id,scope_key,kind,source_id,read_at)
      SELECT ${scope.userId}::uuid,${keyOf(scope)},kind,source_id,${read ? sql`now()` : sql`NULL::timestamptz`}
        FROM visible WHERE kind=${kind} AND source_id=${sourceId}::uuid
      ON CONFLICT (user_id,scope_key,kind,source_id) DO UPDATE
        SET read_at=CASE WHEN excluded.read_at IS NULL THEN NULL ELSE coalesce(operational_inbox_reads.read_at,excluded.read_at) END
      RETURNING source_id`);
    if (!r.rows.length) throw new AppError('Not found.',404,'NOT_FOUND');
    return { read };
  }

  async preference(scope: InboxScope, kind: OperationalKind, enabled: boolean) {
    if (!kindsOf(scope).includes(kind)) throw new AppError('Not found.',404,'NOT_FOUND');
    await this.db.execute(sql`INSERT INTO operational_inbox_preferences(user_id,scope_key,kind,enabled)
      VALUES (${scope.userId}::uuid,${keyOf(scope)},${kind},${enabled})
      ON CONFLICT (user_id,scope_key,kind) DO UPDATE SET enabled=excluded.enabled`);
    return { kind, enabled };
  }
}
