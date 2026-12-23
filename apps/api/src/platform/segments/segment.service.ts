import { and, desc, eq } from 'drizzle-orm';
import {
  platformSegmentInputSchema, reportableCount,
  type PlatformSegmentAudience, type PlatformSegmentCountDto, type PlatformSegmentDto, type PlatformSegmentInput, type PlatformSegmentRule,
} from '@echo-grid-feedback/shared-types';
import type { Database } from '../../db/client';
import { platformSegments, platformSegmentVersions } from '../../db/schema/platform-segments';
import { AppError } from '../../lib/errors';
import { countQuery } from './segment-query';

type Row = typeof platformSegments.$inferSelect;
const dto = (r: Row): PlatformSegmentDto => ({
  id: r.id, audience: r.audience as PlatformSegmentAudience, name: r.name, status: r.status as 'active' | 'archived', version: r.version,
  rules: r.rules as PlatformSegmentRule[], createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString(),
});

/** Platform segments. Counts only: this service has no operation that returns a member, an id of a member or an export. */
export class PlatformSegmentService {
  constructor(private readonly db: Database) {}

  /** Throws a 400 for a rule set outside the allowlist (the same schema the routes use). */
  static parse(input: unknown): PlatformSegmentInput {
    const parsed = platformSegmentInputSchema.safeParse(input);
    if (!parsed.success) throw new AppError('The segment rules are not valid.', 400, 'VALIDATION_ERROR', parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
    return parsed.data;
  }

  async count(audience: PlatformSegmentAudience, rules: PlatformSegmentRule[], now = new Date()): Promise<PlatformSegmentCountDto> {
    const result = await this.db.execute(countQuery(audience, rules));
    const n = Number((result.rows[0] as { n: number } | undefined)?.n ?? 0);
    return reportableCount(n, now);
  }

  async list(): Promise<PlatformSegmentDto[]> {
    return (await this.db.select().from(platformSegments).orderBy(desc(platformSegments.updatedAt)).limit(200)).map(dto);
  }

  async create(actorUserId: string, input: PlatformSegmentInput): Promise<PlatformSegmentDto> {
    return this.db.transaction(async (tx) => {
      const [row] = await tx.insert(platformSegments).values({ audience: input.audience, name: input.name, rules: input.rules, createdBy: actorUserId }).returning();
      await tx.insert(platformSegmentVersions).values({ segmentId: row!.id, version: 1, name: input.name, rules: input.rules, changedBy: actorUserId });
      return dto(row!);
    });
  }

  /** An edit appends a version under a row lock. The audience of a segment never changes. */
  async update(actorUserId: string, id: string, input: PlatformSegmentInput): Promise<PlatformSegmentDto> {
    return this.db.transaction(async (tx) => {
      const [current] = await tx.select().from(platformSegments).where(eq(platformSegments.id, id)).for('update');
      if (!current) throw new AppError('Segment not found.', 404, 'NOT_FOUND');
      if (current.status === 'archived') throw new AppError('An archived segment cannot be edited.', 409, 'CONFLICT');
      if (current.audience !== input.audience) throw new AppError('The audience of a segment cannot change.', 400, 'VALIDATION_ERROR');
      const version = current.version + 1;
      const [row] = await tx.update(platformSegments).set({ name: input.name, rules: input.rules, version, updatedAt: new Date() }).where(eq(platformSegments.id, id)).returning();
      await tx.insert(platformSegmentVersions).values({ segmentId: id, version, name: input.name, rules: input.rules, changedBy: actorUserId });
      return dto(row!);
    });
  }

  async archive(id: string): Promise<PlatformSegmentDto> {
    const [row] = await this.db.update(platformSegments).set({ status: 'archived', updatedAt: new Date() }).where(and(eq(platformSegments.id, id), eq(platformSegments.status, 'active'))).returning();
    if (!row) throw new AppError('Active segment not found.', 404, 'NOT_FOUND');
    return dto(row);
  }

  async get(id: string): Promise<PlatformSegmentDto | null> {
    const [row] = await this.db.select().from(platformSegments).where(eq(platformSegments.id, id));
    return row ? dto(row) : null;
  }

  async countOf(id: string, now = new Date()): Promise<PlatformSegmentCountDto> {
    const segment = await this.get(id);
    if (!segment) throw new AppError('Segment not found.', 404, 'NOT_FOUND');
    return this.count(segment.audience, segment.rules, now);
  }
}
