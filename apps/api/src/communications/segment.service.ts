import { and, desc, eq, sql } from 'drizzle-orm';
import { businessSegmentInputSchema, type BusinessSegmentDto, type BusinessSegmentInput, type BusinessSegmentRule } from '@echo-grid-feedback/shared-types';
import type { Db } from '../db/client';
import { businessSegments } from '../db/schema/business-segments';
import { AppError } from '../lib/errors';
import { memberQuery } from './segment-members';

type Row = typeof businessSegments.$inferSelect;
const dto = (r: Row): BusinessSegmentDto => ({ id: r.id, name: r.name, status: r.status as 'active' | 'archived', version: r.version, rules: r.rules as BusinessSegmentRule[], createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString() });

/** NGMP-04 business-owned saved segments. Every operation takes the caller's business id (from the verified session) and filters by it; another tenant's id is indistinguishable from a missing one. */
export class BusinessSegmentService {
  constructor(private readonly db: Db) {}

  static parse(input: unknown): BusinessSegmentInput {
    const parsed = businessSegmentInputSchema.safeParse(input);
    if (!parsed.success) throw new AppError('The segment rules are not valid.', 400, 'VALIDATION_ERROR', parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
    return parsed.data;
  }

  async count(businessId: string, rules: BusinessSegmentRule[], now = new Date()): Promise<number> {
    const r = await this.db.execute(memberQuery(businessId, rules, now, 'count'));
    return Number((r.rows[0] as { n: number }).n);
  }

  /** Customer ids matching an ACTIVE segment of this business. An unknown, foreign or archived segment resolves to nobody (fail closed). */
  async memberIds(businessId: string, segmentId: string, now: Date): Promise<string[]> {
    const [seg] = await this.db.select().from(businessSegments).where(and(eq(businessSegments.id, segmentId), eq(businessSegments.businessId, businessId), eq(businessSegments.status, 'active')));
    if (!seg) return [];
    const r = await this.db.execute(memberQuery(businessId, seg.rules as BusinessSegmentRule[], now, 'ids'));
    return (r.rows as { id: string }[]).map((x) => x.id);
  }

  async assertUsable(businessId: string, segmentId: string): Promise<void> {
    const [seg] = await this.db.select({ id: businessSegments.id }).from(businessSegments).where(and(eq(businessSegments.id, segmentId), eq(businessSegments.businessId, businessId), eq(businessSegments.status, 'active')));
    if (!seg) throw new AppError('Choose one of your active segments.', 422, 'CAMPAIGN_SEGMENT_INVALID');
  }

  async list(businessId: string): Promise<BusinessSegmentDto[]> {
    return (await this.db.select().from(businessSegments).where(eq(businessSegments.businessId, businessId)).orderBy(desc(businessSegments.updatedAt)).limit(200)).map(dto);
  }

  async create(businessId: string, actor: string, input: BusinessSegmentInput): Promise<BusinessSegmentDto> {
    try {
      const [row] = await this.db.insert(businessSegments).values({ businessId, name: input.name, rules: input.rules, createdBy: actor }).returning();
      return dto(row!);
    } catch (e) { throw this.map(e); }
  }

  async update(businessId: string, id: string, input: BusinessSegmentInput): Promise<BusinessSegmentDto> {
    try {
      const [row] = await this.db.update(businessSegments).set({ name: input.name, rules: input.rules, version: sql`${businessSegments.version} + 1`, updatedAt: new Date() })
        .where(and(eq(businessSegments.id, id), eq(businessSegments.businessId, businessId), eq(businessSegments.status, 'active'))).returning();
      if (!row) throw new AppError('Segment not found.', 404, 'NOT_FOUND');
      return dto(row);
    } catch (e) { throw this.map(e); }
  }

  async archive(businessId: string, id: string): Promise<BusinessSegmentDto> {
    const [row] = await this.db.update(businessSegments).set({ status: 'archived', updatedAt: new Date() })
      .where(and(eq(businessSegments.id, id), eq(businessSegments.businessId, businessId), eq(businessSegments.status, 'active'))).returning();
    if (!row) throw new AppError('Segment not found.', 404, 'NOT_FOUND');
    return dto(row);
  }

  private map(e: unknown): unknown {
    const text = `${(e as { message?: string })?.message ?? ''} ${(e as { cause?: { message?: string } })?.cause?.message ?? ''}`;
    return /business_segments_active_name_uq/.test(text) ? new AppError('You already have an active segment with that name.', 409, 'SEGMENT_NAME_EXISTS') : e;
  }
}
