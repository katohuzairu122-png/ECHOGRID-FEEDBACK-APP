import { and, desc, eq } from 'drizzle-orm';
import type { Database } from '../../db/client';
import { loyaltyCardDesigns, loyaltyPrograms } from '../../db/schema';
import { AppError } from '../../lib/errors';
import { CardDesignError, checkPublishable, validateCardDesign, type CardDesign } from './card-design';

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
export type CardDesignRow = typeof loyaltyCardDesigns.$inferSelect;

/** The pure publish gate speaks draft/active/suspended/ended; map the programme lifecycle onto it. */
const GATE_STATUS: Record<string, 'draft' | 'active' | 'suspended' | 'ended'> = { draft: 'draft', validated: 'draft', active: 'active', inactive: 'suspended', retired: 'ended' };

const notFound = () => new AppError('Card design not found.', 404, 'CARD_DESIGN_NOT_FOUND');
const invalid = (error: unknown): never => {
  if (error instanceof CardDesignError) throw new AppError(error.message, 422, 'CARD_DESIGN_INVALID');
  throw error;
};
const validate = (input: Record<string, unknown>): CardDesign => {
  try { return validateCardDesign(input); } catch (error) { return invalid(error); }
};

/**
 * CCP-04: card-design versions over `loyalty_card_designs`. Every query is scoped by the caller's business; the body is validated by the pure
 * visual-only module before storage. Assets: no business asset registry exists yet, so the set of assets a business owns is EMPTY and a design that
 * references any asset cannot be published (fail closed) until that registry is built. Nothing here touches points, stamps, rewards or money.
 */
export class LoyaltyCardDesignService {
  constructor(private readonly db: Database) {}

  private async lockProgramme(tx: Tx, businessId: string, programId: string) {
    const [programme] = await tx.select({ id: loyaltyPrograms.id, status: loyaltyPrograms.status }).from(loyaltyPrograms)
      .where(and(eq(loyaltyPrograms.id, programId), eq(loyaltyPrograms.businessId, businessId))).for('update').limit(1);
    if (!programme) throw new AppError('Programme not found.', 404, 'PROGRAM_NOT_FOUND');
    return programme;
  }

  private async load(tx: Tx | Database, businessId: string, id: string): Promise<CardDesignRow> {
    const [row] = await tx.select().from(loyaltyCardDesigns).where(and(eq(loyaltyCardDesigns.id, id), eq(loyaltyCardDesigns.businessId, businessId))).limit(1);
    if (!row) throw notFound();
    return row;
  }

  async list(businessId: string, programId: string): Promise<CardDesignRow[]> {
    return this.db.select().from(loyaltyCardDesigns)
      .where(and(eq(loyaltyCardDesigns.businessId, businessId), eq(loyaltyCardDesigns.programId, programId))).orderBy(desc(loyaltyCardDesigns.version));
  }

  get(businessId: string, id: string) { return this.load(this.db, businessId, id); }

  async createDraft(businessId: string, actorUserId: string, programId: string, input: Record<string, unknown>): Promise<CardDesignRow> {
    const design = validate(input);
    return this.db.transaction(async (tx) => {
      await this.lockProgramme(tx, businessId, programId);
      const [latest] = await tx.select({ version: loyaltyCardDesigns.version }).from(loyaltyCardDesigns)
        .where(eq(loyaltyCardDesigns.programId, programId)).orderBy(desc(loyaltyCardDesigns.version)).limit(1);
      const [row] = await tx.insert(loyaltyCardDesigns)
        .values({ businessId, programId, version: (latest?.version ?? 0) + 1, status: 'draft', design, createdBy: actorUserId }).returning();
      return row!;
    });
  }

  async updateDraft(businessId: string, id: string, input: Record<string, unknown>): Promise<CardDesignRow> {
    const design = validate(input);
    return this.db.transaction(async (tx) => {
      const row = await this.load(tx, businessId, id);
      await this.lockProgramme(tx, businessId, row.programId);
      const current = await this.load(tx, businessId, id);
      if (current.status !== 'draft') throw new AppError('Only a draft card design can be edited.', 409, 'CARD_DESIGN_NOT_DRAFT');
      const [updated] = await tx.update(loyaltyCardDesigns).set({ design })
        .where(and(eq(loyaltyCardDesigns.id, id), eq(loyaltyCardDesigns.businessId, businessId), eq(loyaltyCardDesigns.status, 'draft'))).returning();
      if (!updated) throw new AppError('Only a draft card design can be edited.', 409, 'CARD_DESIGN_NOT_DRAFT');
      return updated;
    });
  }

  async publish(businessId: string, id: string): Promise<CardDesignRow> {
    return this.db.transaction(async (tx) => {
      const row = await this.load(tx, businessId, id);
      const programme = await this.lockProgramme(tx, businessId, row.programId);
      const current = await this.load(tx, businessId, id);
      if (current.status !== 'draft') throw new AppError('Only a draft card design can be published.', 409, 'CARD_DESIGN_NOT_DRAFT');
      // Re-validate the stored body: the gate never trusts what is in the row.
      const check = checkPublishable(validate(current.design as Record<string, unknown>), new Set<string>(), GATE_STATUS[programme.status] ?? 'ended');
      if (!check.ok) throw new AppError('This card design cannot be published.', 422, 'CARD_DESIGN_NOT_PUBLISHABLE', { problems: check.problems });
      const now = new Date();
      await tx.update(loyaltyCardDesigns).set({ status: 'archived', archivedAt: now })
        .where(and(eq(loyaltyCardDesigns.programId, row.programId), eq(loyaltyCardDesigns.businessId, businessId), eq(loyaltyCardDesigns.status, 'published')));
      const [published] = await tx.update(loyaltyCardDesigns).set({ status: 'published', publishedAt: now })
        .where(and(eq(loyaltyCardDesigns.id, id), eq(loyaltyCardDesigns.businessId, businessId))).returning();
      return published!;
    });
  }

  async archive(businessId: string, id: string): Promise<CardDesignRow> {
    return this.db.transaction(async (tx) => {
      const row = await this.load(tx, businessId, id);
      await this.lockProgramme(tx, businessId, row.programId);
      const current = await this.load(tx, businessId, id);
      if (current.status === 'archived') throw new AppError('This card design is already archived.', 409, 'CARD_DESIGN_ARCHIVED');
      const [archived] = await tx.update(loyaltyCardDesigns).set({ status: 'archived', archivedAt: new Date() })
        .where(and(eq(loyaltyCardDesigns.id, id), eq(loyaltyCardDesigns.businessId, businessId))).returning();
      return archived!;
    });
  }
}
