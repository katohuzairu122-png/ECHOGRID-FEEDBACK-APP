import { and, desc, eq, gte, or, sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import {
  auditLog, b2bAbuseReports, b2bCommercialBlocks, b2bCommercialListings, b2bInquiries,
  b2bInquiryPreferences, b2bMessageReads, b2bMessages, b2bNotifications, businesses, businessPublicProfiles,
} from '../db/schema';
import { AppError } from '../lib/errors';
import { APPROVED_PLAN_ENTITLEMENTS } from '../communications/approved-plans';
import { commercialParticipant, resolveCommercialPeer } from './b2b-commercial-contacts';
import { requireCommercialPair, isCommercialEntitled } from './b2b-commercial-entitlement';
import { rejectB2bPersonalContact } from './b2b-content-policy';
import { requireNotCommerciallyBlocked } from './b2b-engagement-policy';
import { B2B_REQUESTS_PER_LOCAL_DAY, localDayStart } from './b2b-network.service';

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
type Inquiry = typeof b2bInquiries.$inferSelect;
type Actor = { businessId: string; userId: string };
type Abort = 'spam' | 'harassment' | 'misrepresentation' | 'unauthorized_content' | 'other';
type InboxRow = { id: string; kind: 'inquiry' | 'partnership'; status: string; direction: string; handle: string | null;
  businessName: string; logoAssetId: string | null; preview: string | null; lastAt: Date; unread: number; listingName: string | null };
const missing = () => new AppError('Commercial conversation not found.', 404, 'B2B_NOT_FOUND');
const invalid = (code: string) => new AppError('This commercial action is unavailable.', 409, code);

async function assertCaller(db: Pick<Database, 'select'>, id: string) {
  if (!(await isCommercialEntitled(db, id))) throw new AppError('Your plan does not include this feature.', 403, 'ENTITLEMENT_REQUIRED');
}
function other(inquiry: Inquiry, me: string) {
  return inquiry.requesterBusinessId === me ? inquiry.recipientBusinessId : inquiry.requesterBusinessId;
}
async function scope(tx: Tx, actor: Actor, id: string) {
  const [row] = await tx.select().from(b2bInquiries).where(and(eq(b2bInquiries.id, id),
    or(eq(b2bInquiries.requesterBusinessId, actor.businessId), eq(b2bInquiries.recipientBusinessId, actor.businessId))))
    .for('update').limit(1);
  if (!row) throw missing();
  return row;
}
async function privateAccess(tx: Tx, actor: Actor, inquiry: Inquiry, writing = false) {
  const peer = other(inquiry, actor.businessId);
  await requireNotCommerciallyBlocked(tx, actor.businessId, peer);
  await requireCommercialPair(tx, actor.businessId, peer);
  await commercialParticipant(tx, actor.businessId, false);
  await commercialParticipant(tx, peer, false);
  if (writing) {
    // Only the recipient's opt-in permits continuation. The recipient can
    // withdraw, close or block at any time, including after a downgrade.
    const [preference] = await tx.select({ id: b2bInquiryPreferences.businessId }).from(b2bInquiryPreferences)
      .where(eq(b2bInquiryPreferences.businessId, inquiry.recipientBusinessId)).for('share').limit(1);
    if (!preference) throw missing();
    if (inquiry.status !== 'open') throw invalid('B2B_INQUIRY_CLOSED');
  }
}
async function audit(tx: Tx, actor: Actor, event: string, id: string, metadata: object = {}) {
  await tx.insert(auditLog).values({
    businessId: actor.businessId, actorUserId: actor.userId, action: `b2b.inquiry.${event}`,
    entityType: 'b2b_inquiry', entityId: id, metadata,
  });
}
async function notice(tx: Tx, recipient: string, inquiryId: string, event: 'inquiry_received' | 'inquiry_reply' | 'inquiry_closed', source: string) {
  const subject = event === 'inquiry_received' ? 'New commercial inquiry' : event === 'inquiry_reply' ? 'New commercial reply' : 'Commercial inquiry closed';
  // No peer contact, message preview, product detail or inferred subscription is exposed.
  await tx.insert(b2bNotifications).values({
    recipientBusinessId: recipient, eventKey: `inquiry:${source}:${event}`, eventType: event,
    subject, body: 'Open Business Network to check your access.', resourceType: 'inquiry', resourceId: inquiryId,
  }).onConflictDoNothing();
}
const paidPlans = APPROVED_PLAN_ENTITLEMENTS.filter((plan) => plan.features.includes('b2b_commercial')).map((plan) => plan.planId);

export class B2bInquiriesService {
  constructor(private readonly db: Database) {}

  async preference(businessId: string) {
    const [row] = await this.db.select({ id: b2bInquiryPreferences.businessId }).from(b2bInquiryPreferences)
      .where(eq(b2bInquiryPreferences.businessId, businessId)).limit(1);
    return { accepting: !!row };
  }

  async setPreference(actor: Actor, accepting: boolean) {
    return this.db.transaction(async (tx) => {
      let changed: boolean;
      if (accepting) {
        await assertCaller(tx, actor.businessId);
        await commercialParticipant(tx, actor.businessId, true);
        changed = (await tx.insert(b2bInquiryPreferences).values({ businessId: actor.businessId, updatedBy: actor.userId })
          .onConflictDoNothing().returning()).length > 0;
      } else {
        changed = (await tx.delete(b2bInquiryPreferences).where(eq(b2bInquiryPreferences.businessId, actor.businessId)).returning()).length > 0;
      }
      if (changed) await audit(tx, actor, accepting ? 'opt_in' : 'opt_out', actor.businessId);
      return { accepting };
    });
  }

  async open(actor: Actor, handle: string, listingId: string | null, key: string, message: string) {
    rejectB2bPersonalContact(message);
    return this.db.transaction(async (tx) => {
      await assertCaller(tx, actor.businessId);
      await commercialParticipant(tx, actor.businessId, false);
      const peer = await resolveCommercialPeer(tx, actor.businessId, handle);
      await requireCommercialPair(tx, actor.businessId, peer.id);
      await requireNotCommerciallyBlocked(tx, actor.businessId, peer.id);
      const [pref] = await tx.select({ id: b2bInquiryPreferences.businessId }).from(b2bInquiryPreferences)
        .where(eq(b2bInquiryPreferences.businessId, peer.id)).for('share').limit(1);
      if (!pref) throw missing();
      const [a, b] = [actor.businessId, peer.id].sort();
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`b2b-inquiry-pair:${a}:${b}`}, 0))`);
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`b2b-inquiry-sender:${actor.businessId}`}, 0))`);
      const [previous] = await tx.select().from(b2bInquiries)
        .where(and(eq(b2bInquiries.requesterBusinessId, actor.businessId), eq(b2bInquiries.idempotencyKey, key))).limit(1);
      if (previous) {
        const [first] = await tx.select({ body: b2bMessages.body }).from(b2bMessages)
          .where(eq(b2bMessages.inquiryId, previous.id)).orderBy(b2bMessages.createdAt, b2bMessages.id).limit(1);
        if (previous.recipientBusinessId !== peer.id || previous.listingId !== listingId || first?.body !== message) throw invalid('B2B_IDEMPOTENCY_CONFLICT');
        return { id: previous.id, status: previous.status, created: false };
      }
      if (listingId) {
        const [listing] = await tx.select({ id: b2bCommercialListings.id }).from(b2bCommercialListings)
          .where(and(eq(b2bCommercialListings.id, listingId), eq(b2bCommercialListings.businessId, peer.id), eq(b2bCommercialListings.status, 'published'))).for('share').limit(1);
        if (!listing) throw missing();
      }
      const [timezone] = await tx.select({ value: businesses.defaultTimezone }).from(businesses).where(eq(businesses.id, actor.businessId)).limit(1);
      if (!timezone) throw missing();
      const start = localDayStart(new Date(), timezone.value);
      const [count] = await tx.select({ n: sql<number>`count(*)::int` }).from(b2bInquiries)
        .where(and(eq(b2bInquiries.requesterBusinessId, actor.businessId), gte(b2bInquiries.createdAt, start)));
      if ((count?.n ?? 0) >= B2B_REQUESTS_PER_LOCAL_DAY) throw invalid('B2B_DAILY_REQUEST_LIMIT');
      const [row] = await tx.insert(b2bInquiries).values({
        requesterBusinessId: actor.businessId, recipientBusinessId: peer.id, listingId, openedBy: actor.userId, idempotencyKey: key,
      }).onConflictDoNothing().returning();
      if (!row) throw invalid('B2B_INQUIRY_ALREADY_OPEN');
      await tx.insert(b2bMessages).values({ inquiryId: row.id, senderBusinessId: actor.businessId, senderUserId: actor.userId, body: message });
      await audit(tx, actor, 'opened', row.id, { recipientBusinessId: peer.id, listingId });
      await notice(tx, peer.id, row.id, 'inquiry_received', row.id);
      return { id: row.id, status: row.status, created: true };
    });
  }

  async read(actor: Actor, id: string, limit: number, offset: number) {
    return this.db.transaction(async (tx) => {
      const inquiry = await scope(tx, actor, id);
      await privateAccess(tx, actor, inquiry);
      // B2B-EXT-11A: the counterparty's internal business id is never returned; each message carries a thread-scoped own/peer marker.
      const rows = await tx.select({ id: b2bMessages.id, body: b2bMessages.body,
        sender: sql<'own' | 'peer'>`CASE WHEN ${b2bMessages.senderBusinessId} = ${actor.businessId} THEN 'own' ELSE 'peer' END`, createdAt: b2bMessages.createdAt }).from(b2bMessages)
        .where(eq(b2bMessages.inquiryId, id)).orderBy(desc(b2bMessages.createdAt), desc(b2bMessages.id)).limit(limit + 1).offset(offset);
      const [peer] = await tx.select({ name: businesses.name, handle: businessPublicProfiles.profileHandle }).from(businesses)
        .leftJoin(businessPublicProfiles, and(eq(businessPublicProfiles.businessId, businesses.id), eq(businessPublicProfiles.publicationState, 'published')))
        .where(eq(businesses.id, other(inquiry, actor.businessId))).limit(1);
      return { id, status: inquiry.status, peerName: peer?.name ?? null, peerHandle: peer?.handle ?? null, data: rows.slice(0, limit), page: { limit, offset, hasMore: rows.length > limit } };
    });
  }

  async markRead(actor: Actor, id: string, messageIds: string[]) {
    return this.db.transaction(async (tx) => {
      const inquiry = await scope(tx, actor, id);
      await privateAccess(tx, actor, inquiry);
      const ids = [...new Set(messageIds)];
      if (!ids.length) return { read: true };
      const rows = await tx.select({ id: b2bMessages.id }).from(b2bMessages)
        .where(and(eq(b2bMessages.inquiryId, id), sql`${b2bMessages.senderBusinessId} <> ${actor.businessId}`,
          sql`${b2bMessages.id} IN (${sql.join(ids.map((value) => sql`${value}::uuid`), sql`, `)})`));
      if (rows.length) await tx.insert(b2bMessageReads)
        .values(rows.map((row) => ({ messageId: row.id, inquiryId: id, businessId: actor.businessId, userId: actor.userId }))).onConflictDoNothing();
      return { read: true };
    });
  }

  async reply(actor: Actor, id: string, message: string) {
    rejectB2bPersonalContact(message);
    return this.db.transaction(async (tx) => {
      const inquiry = await scope(tx, actor, id);
      await privateAccess(tx, actor, inquiry, true);
      const [row] = await tx.insert(b2bMessages)
        .values({ inquiryId: id, senderBusinessId: actor.businessId, senderUserId: actor.userId, body: message }).returning({ id: b2bMessages.id });
      if (!row) throw invalid('B2B_INQUIRY_WRITE_FAILED');
      await notice(tx, other(inquiry, actor.businessId), id, 'inquiry_reply', row.id);
      return row;
    });
  }

  async closeOrBlock(actor: Actor, id: string, block: boolean) {
    return this.db.transaction(async (tx) => {
      const inquiry = await scope(tx, actor, id);
      const peer = other(inquiry, actor.businessId);
      if (block) {
        const added = await tx.insert(b2bCommercialBlocks).values({ blockerBusinessId: actor.businessId, blockedBusinessId: peer, userId: actor.userId }).onConflictDoNothing().returning();
        if (added.length) await audit(tx, actor, 'blocked', id, { peer });
      }
      if (inquiry.status === 'open') {
        await tx.update(b2bInquiries).set({ status: 'closed', closedBy: actor.userId, closedAt: new Date() }).where(eq(b2bInquiries.id, id));
        await audit(tx, actor, 'closed', id);
        await notice(tx, peer, id, 'inquiry_closed', id);
      }
      return { id, status: 'closed' as const };
    });
  }

  async report(actor: Actor, id: string, reasonCode: Abort, details?: string | undefined) {
    if (details) rejectB2bPersonalContact(details);
    return this.db.transaction(async (tx) => {
      const inquiry = await scope(tx, actor, id);
      const [previous] = await tx.select({ id: b2bAbuseReports.id, status: b2bAbuseReports.status }).from(b2bAbuseReports)
        .where(and(eq(b2bAbuseReports.reporterBusinessId, actor.businessId), eq(b2bAbuseReports.resourceId, id),
          eq(b2bAbuseReports.resourceType, 'inquiry'), or(eq(b2bAbuseReports.status, 'open'), eq(b2bAbuseReports.status, 'reviewing')))).limit(1);
      if (previous) return previous;
      const [report] = await tx.insert(b2bAbuseReports).values({
        reporterBusinessId: actor.businessId, targetBusinessId: other(inquiry, actor.businessId), reporterUserId: actor.userId,
        resourceType: 'inquiry', resourceId: id, reasonCode, details: details ?? null,
      }).returning({ id: b2bAbuseReports.id, status: b2bAbuseReports.status });
      if (!report) throw invalid('B2B_INQUIRY_REPORT_FAILED');
      return report;
    });
  }

  /** Minimal actionable IDs available even after downgrade; no peers, messages or listing data. */
  async exits(actor: Actor, limit: number, offset: number) {
    const rows = await this.db.select({ id: b2bInquiries.id, status: b2bInquiries.status }).from(b2bInquiries)
      .where(or(eq(b2bInquiries.requesterBusinessId, actor.businessId), eq(b2bInquiries.recipientBusinessId, actor.businessId)))
      .orderBy(desc(b2bInquiries.createdAt), desc(b2bInquiries.id)).limit(limit + 1).offset(offset);
    return { data: rows.slice(0, limit), page: { limit, offset, hasMore: rows.length > limit } };
  }

  /** Counts only currently entitled, unblocked relationships; no preview or contact data. */
  async totals(me: string, userId: string) {
    const eligiblePlans = sql.join(paidPlans.map((plan) => sql`${plan}`), sql`, `);
    const result = await this.db.execute<{ incoming: number; outgoing: number; unread: number }>(sql`
      WITH conversations AS (
        SELECT id, 'inquiry' AS kind, status, requester_business_id, recipient_business_id,
          CASE WHEN requester_business_id=${me} THEN recipient_business_id ELSE requester_business_id END AS peer
        FROM b2b_inquiries WHERE ${me} IN (requester_business_id,recipient_business_id)
        UNION ALL
        SELECT id,'partnership',status,business_a_id,business_b_id, CASE WHEN business_a_id=${me} THEN business_b_id ELSE business_a_id END
        FROM b2b_partnerships WHERE status='active' AND ${me} IN (business_a_id,business_b_id)
      ), paid AS (
        SELECT s.business_id FROM business_subscriptions s JOIN subscription_plans p ON p.id=s.plan_id
        WHERE p.key IN (${eligiblePlans}) AND ((s.status='active' AND (s.current_period_end IS NULL OR s.current_period_end>now()))
          OR (s.status='trialing' AND s.trial_ends_at>now()))
      ), permitted AS (
        SELECT c.* FROM conversations c
        JOIN paid ON paid.business_id=c.peer
        JOIN businesses b ON b.id=c.peer AND b.status='active' AND b.deleted_at IS NULL
        JOIN b2b_participations p ON p.business_id=c.peer AND p.status='active'
        JOIN business_verifications v ON v.business_id=c.peer AND v.state='verified' AND v.verified_at IS NOT NULL AND (v.expires_at IS NULL OR v.expires_at>now())
        WHERE EXISTS (SELECT 1 FROM paid WHERE business_id=${me})
          AND NOT EXISTS (SELECT 1 FROM b2b_commercial_blocks x WHERE
            (x.blocker_business_id=${me} AND x.blocked_business_id=c.peer) OR (x.blocker_business_id=c.peer AND x.blocked_business_id=${me}))
      )
      SELECT
        (SELECT count(*)::int FROM permitted WHERE kind='inquiry' AND status='open' AND recipient_business_id=${me}) AS incoming,
        (SELECT count(*)::int FROM permitted WHERE kind='inquiry' AND status='open' AND requester_business_id=${me}) AS outgoing,
        (SELECT count(*)::int FROM permitted c JOIN b2b_messages m ON
          (c.kind='inquiry' AND m.inquiry_id=c.id) OR (c.kind='partnership' AND m.partnership_id=c.id)
          LEFT JOIN b2b_message_reads r ON r.message_id=m.id AND r.user_id=${userId} AND r.business_id=${me}
          WHERE m.sender_business_id<>${me} AND r.message_id IS NULL) AS unread
    `);
    return result.rows[0] ?? { incoming: 0, outgoing: 0, unread: 0 };
  }

  async inbox(actor: Actor, limit: number, offset: number, direction: 'incoming' | 'outgoing' | 'all') {
    await assertCaller(this.db, actor.businessId);
    await commercialParticipant(this.db, actor.businessId, false);
    const me = actor.businessId;
    const eligiblePlans = sql.join(paidPlans.map((plan) => sql`${plan}`), sql`, `);
    const result = await this.db.execute<InboxRow>(sql`
      WITH scoped AS (
        SELECT id, 'inquiry' AS kind, status, created_at, listing_id,
          CASE WHEN requester_business_id = ${me} THEN recipient_business_id ELSE requester_business_id END AS peer,
          CASE WHEN requester_business_id = ${me} THEN 'outgoing' ELSE 'incoming' END AS direction
        FROM b2b_inquiries WHERE ${me} IN (requester_business_id, recipient_business_id)
        UNION ALL
        SELECT id, 'partnership', status, created_at, null::uuid,
          CASE WHEN business_a_id = ${me} THEN business_b_id ELSE business_a_id END, 'partnership'
        FROM b2b_partnerships WHERE ${me} IN (business_a_id, business_b_id) AND status = 'active'
      ),
      commercial AS (
        SELECT s.business_id FROM business_subscriptions s JOIN subscription_plans p ON p.id=s.plan_id
        WHERE p.key IN (${eligiblePlans}) AND (
          (s.status='active' AND (s.current_period_end IS NULL OR s.current_period_end > now()))
          OR (s.status='trialing' AND s.trial_ends_at > now())
        )
      )
      SELECT c.id, c.kind, c.status, c.direction, b.name AS "businessName", bp.profile_handle AS handle, media.id AS "logoAssetId",
        left(last.body, 140) AS preview, coalesce(last.created_at,c.created_at) AS "lastAt",
        coalesce(unread.n,0) AS unread, l.name AS "listingName"
      FROM scoped c
      JOIN commercial sub ON sub.business_id=c.peer
      JOIN businesses b ON b.id=c.peer AND b.status='active' AND b.deleted_at IS NULL
      JOIN b2b_participations p ON p.business_id=c.peer AND p.status='active'
      JOIN business_verifications v ON v.business_id=c.peer AND v.state='verified' AND v.verified_at IS NOT NULL AND (v.expires_at IS NULL OR v.expires_at > now())
      LEFT JOIN business_public_profiles bp ON bp.business_id=c.peer AND bp.publication_state='published'
      LEFT JOIN business_profile_revision_presentation pp ON pp.revision_id=bp.published_revision_id AND pp.business_id=c.peer
      LEFT JOIN business_assets media ON media.id=pp.logo_asset_id AND media.business_id=c.peer AND media.status='ready' AND media.kind='profile_logo'
      LEFT JOIN b2b_commercial_listings l ON l.id=c.listing_id AND l.status='published'
      LEFT JOIN LATERAL (
        SELECT m.body,m.created_at FROM b2b_messages m
        WHERE (c.kind='inquiry' AND m.inquiry_id=c.id) OR (c.kind='partnership' AND m.partnership_id=c.id)
        ORDER BY m.created_at DESC,m.id DESC LIMIT 1
      ) last ON true
      LEFT JOIN LATERAL (
        SELECT count(*)::int AS n FROM b2b_messages m LEFT JOIN b2b_message_reads r ON r.message_id=m.id AND r.user_id=${actor.userId} AND r.business_id=${me}
        WHERE ((c.kind='inquiry' AND m.inquiry_id=c.id) OR (c.kind='partnership' AND m.partnership_id=c.id))
          AND m.sender_business_id<> ${me} AND r.message_id IS NULL
      ) unread ON true
      WHERE EXISTS (SELECT 1 FROM commercial WHERE business_id=${me})
        AND (${direction}='all' OR c.direction=${direction})
        AND NOT EXISTS (SELECT 1 FROM b2b_commercial_blocks x WHERE
          (x.blocker_business_id=${me} AND x.blocked_business_id=c.peer) OR (x.blocker_business_id=c.peer AND x.blocked_business_id=${me}))
      ORDER BY coalesce(last.created_at,c.created_at) DESC,c.kind,c.id DESC LIMIT ${limit + 1} OFFSET ${offset}
    `);
    return { data: result.rows.slice(0, limit), page: { limit, offset, hasMore: result.rows.length > limit } };
  }
}
