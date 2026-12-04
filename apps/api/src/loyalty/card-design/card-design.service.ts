import { findStarterCardDesign } from './card-design-starters';
import { and, desc, eq } from 'drizzle-orm';
import type { Database } from '../../db/client';
import { loyaltyCardDesigns, loyaltyPrograms } from '../../db/schema';
import { AppError } from '../../lib/errors';
import { BusinessAssetService, ownedAssetIdsForDesign, SLOT_KIND } from '../../assets/business-asset.service';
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
 * visual-only module before storage. Assets: the publish gate asks the asset registry which of the design's images are `ready` assets of THIS business
 * with the right kind for their slot; any other reference (another business's, pending, removed, wrong kind, unknown) blocks publication.
 * Nothing here touches points, stamps, rewards or money.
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

  /**
   * Applies a starter: the starter's design plus the business's own visual overrides, validated by the same module as any other draft. The starter must
   * belong to the programme's own type, so a card is never started from another programme type's look.
   */
  async createDraftFromStarter(businessId: string, actorUserId: string, programId: string, starterId: string, overrides: Record<string, unknown>): Promise<CardDesignRow> {
    const starter = findStarterCardDesign(starterId);
    if (!starter) throw new AppError('Starter not found.', 404, 'CARD_STARTER_NOT_FOUND');
    const [programme] = await this.db.select({ type: loyaltyPrograms.type }).from(loyaltyPrograms)
      .where(and(eq(loyaltyPrograms.id, programId), eq(loyaltyPrograms.businessId, businessId))).limit(1);
    if (!programme) throw new AppError('Programme not found.', 404, 'PROGRAM_NOT_FOUND');
    if (programme.type !== starter.programmeType) throw new AppError('This starter is for a different programme type.', 422, 'CARD_STARTER_TYPE_MISMATCH');
    return this.createDraft(businessId, actorUserId, programId, { ...starter.design, ...overrides });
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
      const body = current.design as Record<string, unknown>;
      const referenced = Object.keys(SLOT_KIND).map((slot) => body[slot]).filter((v): v is string => typeof v === 'string');
      const owned = ownedAssetIdsForDesign(body, await BusinessAssetService.readyAmong(tx, businessId, referenced));
      const check = checkPublishable(validate(body), owned, GATE_STATUS[programme.status] ?? 'ended');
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
