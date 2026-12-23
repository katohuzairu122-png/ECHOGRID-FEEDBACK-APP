import { and, desc, eq, sql } from 'drizzle-orm';
import { reportableCount, platformAnnouncementInputSchema, type PlatformAnnouncementDto, type PlatformAnnouncementInput, type PlatformSegmentRule, type BusinessAnnouncementDto } from '@echo-grid-feedback/shared-types';
import type { Database } from '../../db/client';
import type { PlatformRole } from '../../db/schema/users';
import { platformAnnouncements, platformAnnouncementRecipients } from '../../db/schema/platform-announcements';
import { platformSegments } from '../../db/schema/platform-segments';
import { AppError } from '../../lib/errors';
import { resolveNetworkAuthority } from '../network-authority';
import { ruleCondition } from '../segments/segment-query';

type Row = typeof platformAnnouncements.$inferSelect;
type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
const iso = (d: Date | null) => d?.toISOString() ?? null;
const dto = (r: Row, counts: { recipients: number; reads: number } | null): PlatformAnnouncementDto => ({
  id: r.id, title: r.title, body: r.body, status: r.status as PlatformAnnouncementDto['status'], version: r.version, segmentId: r.segmentId,
  segmentVersion: r.segmentVersion, recipientCount: counts?.recipients ?? null, readCount: counts?.reads ?? null,
  publishedAt: iso(r.publishedAt), withdrawnAt: iso(r.withdrawnAt), createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString(),
});

/** The businesses an announcement reaches: active, not deleted, and matching every pinned rule. One set-based statement; no business data is read into the application. */
function recipientSelect(rules: PlatformSegmentRule[]) {
  const where = rules.reduce((acc, rule) => sql`${acc} AND ${ruleCondition('business', rule)}`, sql`b.deleted_at IS NULL AND b.status = 'active'`);
  return sql`SELECT b.id FROM businesses b WHERE ${where}`;
}

/**
 * NGMP-03 platform announcements. Platform administrators draft and preview; PUBLISHING and WITHDRAWING need official authority (the verified owner or an
 * Owner-delegated publisher), re-resolved from the database under row locks inside the same transaction. The platform only ever sees counts of recipients
 * and reads, never which person at a business read an announcement.
 */
export class PlatformAnnouncementService {
  constructor(private readonly db: Database) {}

  static parse(input: unknown): PlatformAnnouncementInput {
    const parsed = platformAnnouncementInputSchema.safeParse(input);
    if (!parsed.success) throw new AppError('The announcement is not valid.', 400, 'VALIDATION_ERROR', parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
    return parsed.data;
  }

  private async segmentRules(tx: Pick<Database, 'select'>, segmentId: string | null) {
    if (!segmentId) return null;
    const [seg] = await tx.select().from(platformSegments).where(eq(platformSegments.id, segmentId));
    if (!seg || seg.audience !== 'business' || seg.status !== 'active') throw new AppError('Choose an active business segment.', 422, 'ANNOUNCEMENT_SEGMENT_INVALID');
    return { version: seg.version, rules: seg.rules as PlatformSegmentRule[] };
  }

  async create(actorUserId: string, input: PlatformAnnouncementInput): Promise<PlatformAnnouncementDto> {
    await this.segmentRules(this.db, input.segmentId);
    const [row] = await this.db.insert(platformAnnouncements).values({ title: input.title, body: input.body, segmentId: input.segmentId, createdBy: actorUserId }).returning();
    return dto(row!, null);
  }

  async update(id: string, input: PlatformAnnouncementInput): Promise<PlatformAnnouncementDto> {
    return this.db.transaction(async (tx) => {
      const [cur] = await tx.select().from(platformAnnouncements).where(eq(platformAnnouncements.id, id)).for('update');
      if (!cur) throw new AppError('Announcement not found.', 404, 'NOT_FOUND');
      if (cur.status !== 'draft') throw new AppError('Only a draft can be edited.', 409, 'ANNOUNCEMENT_NOT_DRAFT');
      await this.segmentRules(tx, input.segmentId);
      const [row] = await tx.update(platformAnnouncements).set({ title: input.title, body: input.body, segmentId: input.segmentId, version: cur.version + 1, updatedAt: new Date() })
        .where(eq(platformAnnouncements.id, id)).returning();
      return dto(row!, null);
    });
  }

  async list(): Promise<PlatformAnnouncementDto[]> {
    const rows = await this.db.select().from(platformAnnouncements).orderBy(desc(platformAnnouncements.updatedAt)).limit(200);
    const counts = await this.db.execute(sql`SELECT announcement_id, count(*)::int AS recipients, count(read_at)::int AS reads FROM platform_announcement_recipients GROUP BY announcement_id`);
    const byId = new Map((counts.rows as { announcement_id: string; recipients: number; reads: number }[]).map((r) => [r.announcement_id, { recipients: r.recipients, reads: r.reads }]));
    return rows.map((r) => dto(r, r.status === 'draft' ? null : byId.get(r.id) ?? { recipients: 0, reads: 0 }));
  }

  /** Audience size for a draft, suppressed below the reporting floor. Never returns a business id or name. */
  async previewAudience(id: string) {
    const [row] = await this.db.select().from(platformAnnouncements).where(eq(platformAnnouncements.id, id));
    if (!row) throw new AppError('Announcement not found.', 404, 'NOT_FOUND');
    const seg = await this.segmentRules(this.db, row.segmentId);
    const result = await this.db.execute(sql`SELECT count(*)::int AS n FROM (${recipientSelect(seg?.rules ?? [])}) r`);
    return reportableCount(Number((result.rows[0] as { n: number }).n), new Date());
  }

  async publish(id: string, actorUserId: string, role: PlatformRole): Promise<PlatformAnnouncementDto> {
    return this.db.transaction(async (tx) => {
      await this.requireAuthority(tx, actorUserId, role, 'network:publish_direct');
      const [cur] = await tx.select().from(platformAnnouncements).where(eq(platformAnnouncements.id, id)).for('update');
      if (!cur) throw new AppError('Announcement not found.', 404, 'NOT_FOUND');
      if (cur.status !== 'draft') throw new AppError('Only a draft can be published.', 409, 'ANNOUNCEMENT_NOT_DRAFT');
      const seg = await this.segmentRules(tx, cur.segmentId);
      const now = new Date();
      const [row] = await tx.update(platformAnnouncements).set({
        status: 'published', publishedAt: now, publishedBy: actorUserId, updatedAt: now,
        segmentVersion: seg?.version ?? null, rulesSnapshot: seg ? seg.rules : null,
      }).where(eq(platformAnnouncements.id, id)).returning();
      const inserted = await tx.execute(sql`INSERT INTO platform_announcement_recipients (announcement_id, business_id)
        SELECT ${id}::uuid, r.id FROM (${recipientSelect(seg?.rules ?? [])}) r ON CONFLICT DO NOTHING RETURNING business_id`);
      return dto(row!, { recipients: inserted.rows.length, reads: 0 });
    });
  }

  async withdraw(id: string, actorUserId: string, role: PlatformRole): Promise<PlatformAnnouncementDto> {
    return this.db.transaction(async (tx) => {
      await this.requireAuthority(tx, actorUserId, role, 'network:publish_direct');
      const [cur] = await tx.select().from(platformAnnouncements).where(eq(platformAnnouncements.id, id)).for('update');
      if (!cur) throw new AppError('Announcement not found.', 404, 'NOT_FOUND');
      if (cur.status !== 'published') throw new AppError('Only a published announcement can be withdrawn.', 409, 'ANNOUNCEMENT_NOT_PUBLISHED');
      const now = new Date();
      const [row] = await tx.update(platformAnnouncements).set({ status: 'withdrawn', withdrawnAt: now, withdrawnBy: actorUserId, updatedAt: now }).where(eq(platformAnnouncements.id, id)).returning();
      return dto(row!, null);
    });
  }

  private async requireAuthority(tx: Tx, userId: string, role: PlatformRole, permission: 'network:publish_direct') {
    const authority = await resolveNetworkAuthority(tx as unknown as Parameters<typeof resolveNetworkAuthority>[0], userId, role, { lock: true });
    if (!authority.permissions.has(permission)) throw new AppError(`Missing required platform permission: ${permission}.`, 403, 'PLATFORM_PERMISSION_DENIED', { requiredPermission: permission });
  }

  // ---- business side: a business sees only its own recipient rows of published announcements ----
  async listForBusiness(businessId: string, limit = 25): Promise<{ unread: number; items: BusinessAnnouncementDto[] }> {
    const rows = await this.db.select({ a: platformAnnouncements, r: platformAnnouncementRecipients }).from(platformAnnouncementRecipients)
      .innerJoin(platformAnnouncements, eq(platformAnnouncements.id, platformAnnouncementRecipients.announcementId))
      .where(and(eq(platformAnnouncementRecipients.businessId, businessId), eq(platformAnnouncements.status, 'published')))
      .orderBy(desc(platformAnnouncements.publishedAt)).limit(limit);
    const items = rows.map(({ a, r }) => ({ id: a.id, title: a.title, body: a.body, publishedAt: a.publishedAt!.toISOString(), read: r.readAt !== null }));
    return { unread: items.filter((i) => !i.read).length, items };
  }

  async markRead(businessId: string, id: string) {
    const r = await this.db.execute(sql`UPDATE platform_announcement_recipients x SET read_at = coalesce(x.read_at, now())
      FROM platform_announcements a WHERE a.id = x.announcement_id AND a.status = 'published' AND x.announcement_id = ${id}::uuid AND x.business_id = ${businessId}::uuid RETURNING x.announcement_id`);
    if (!r.rows.length) throw new AppError('Not found.', 404, 'NOT_FOUND');
    return { read: true };
  }
}
