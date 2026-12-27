import { and, eq, sql } from 'drizzle-orm';
import { allocateLiability, coalitionSharesSchema } from '@echo-grid-feedback/shared-types';
import type { Database } from '../../db/client';
import { businesses, loyaltyCoalitionLiabilityEntries, loyaltyCoalitionMembers, loyaltyCoalitions } from '../../db/schema';
import { AppError } from '../../lib/errors';
import { FamilySettingsService, assertOwner } from './common';

/**
 * D12-MASTER-R02F: coalition governance. A coalition is owned by one business; another business joins ONLY by its own Owner's explicit consent (recorded with who and when)
 * and only while its own coalition family is active. Liability allocation is an append-only record of who owes which share of a stated amount; it moves no money.
 * Cross-business redemption and financial settlement do NOT exist: the method below always refuses until the governing rules are approved by the Owner.
 */
export class CoalitionService {
  private readonly settings: FamilySettingsService;
  constructor(private readonly db: Database) { this.settings = new FamilySettingsService(db); }

  private async owned(businessId: string, coalitionId: string, tx: Pick<Database, 'select'> = this.db) {
    const [c] = await tx.select().from(loyaltyCoalitions).where(and(eq(loyaltyCoalitions.id, coalitionId), eq(loyaltyCoalitions.ownerBusinessId, businessId))).limit(1);
    if (!c) throw new AppError('Coalition not found.', 404, 'COALITION_NOT_FOUND');
    return c;
  }

  async create(businessId: string, userId: string, name: string) {
    await assertOwner(this.db, userId, businessId);
    await this.settings.requireActive(businessId, 'coalition');
    const clean = name.trim();
    if (!clean || clean.length > 80) throw new AppError('The coalition name is not valid.', 422, 'COALITION_NAME_INVALID');
    return this.db.transaction(async (tx) => {
      const [c] = await tx.insert(loyaltyCoalitions).values({ ownerBusinessId: businessId, name: clean, createdBy: userId }).returning();
      await tx.insert(loyaltyCoalitionMembers).values({ coalitionId: c!.id, businessId, state: 'consented', consentedBy: userId, consentedAt: new Date() });
      return c!;
    });
  }

  async invite(businessId: string, userId: string, coalitionId: string, targetBusinessId: string) {
    await assertOwner(this.db, userId, businessId);
    const coalition = await this.owned(businessId, coalitionId);
    if (coalition.status === 'suspended') throw new AppError('The coalition is suspended.', 409, 'COALITION_SUSPENDED');
    const [target] = await this.db.select({ id: businesses.id }).from(businesses).where(eq(businesses.id, targetBusinessId)).limit(1);
    if (!target) throw new AppError('Business not found.', 404, 'BUSINESS_NOT_FOUND');
    const [row] = await this.db.insert(loyaltyCoalitionMembers).values({ coalitionId, businessId: targetBusinessId })
      .onConflictDoNothing().returning();
    if (!row) throw new AppError('This business was already invited.', 409, 'COALITION_ALREADY_INVITED');
    return row;
  }

  /** The INVITED business's own Owner consents. Nobody can consent on behalf of another business. */
  async consent(businessId: string, userId: string, coalitionId: string) {
    await assertOwner(this.db, userId, businessId);
    await this.settings.requireActive(businessId, 'coalition');
    const [row] = await this.db.update(loyaltyCoalitionMembers).set({ state: 'consented', consentedBy: userId, consentedAt: new Date() })
      .where(and(eq(loyaltyCoalitionMembers.coalitionId, coalitionId), eq(loyaltyCoalitionMembers.businessId, businessId), eq(loyaltyCoalitionMembers.state, 'invited'))).returning();
    if (!row) throw new AppError('There is no pending invitation for this business.', 404, 'COALITION_INVITATION_NOT_FOUND');
    return row;
  }

  /** A member withdraws. An active coalition is suspended (its shares no longer total 100%) until the owner re-agrees the shares. */
  async withdraw(businessId: string, userId: string, coalitionId: string) {
    await assertOwner(this.db, userId, businessId);
    return this.db.transaction(async (tx) => {
      const [row] = await tx.update(loyaltyCoalitionMembers).set({ state: 'withdrawn', shareBps: null })
        .where(and(eq(loyaltyCoalitionMembers.coalitionId, coalitionId), eq(loyaltyCoalitionMembers.businessId, businessId), sql`${loyaltyCoalitionMembers.state} IN ('invited','consented')`)).returning();
      if (!row) throw new AppError('This business is not a member.', 404, 'COALITION_MEMBER_NOT_FOUND');
      await tx.update(loyaltyCoalitions).set({ status: 'suspended' }).where(and(eq(loyaltyCoalitions.id, coalitionId), eq(loyaltyCoalitions.status, 'active')));
      return row;
    });
  }

  async setShares(businessId: string, userId: string, coalitionId: string, input: unknown) {
    await assertOwner(this.db, userId, businessId);
    const parsed = coalitionSharesSchema.safeParse(input);
    if (!parsed.success) throw new AppError('The shares must total 100%.', 422, 'COALITION_SHARES_INVALID');
    return this.db.transaction(async (tx) => {
      await this.owned(businessId, coalitionId, tx);
      const members = await tx.select().from(loyaltyCoalitionMembers).where(and(eq(loyaltyCoalitionMembers.coalitionId, coalitionId), eq(loyaltyCoalitionMembers.state, 'consented'))).for('update');
      const ids = new Set(members.map((m) => m.businessId));
      if (parsed.data.length !== ids.size || parsed.data.some((s) => !ids.has(s.businessId))) throw new AppError('Shares must cover exactly the consenting members.', 422, 'COALITION_SHARES_MEMBERS_MISMATCH');
      for (const s of parsed.data) await tx.update(loyaltyCoalitionMembers).set({ shareBps: s.shareBps }).where(and(eq(loyaltyCoalitionMembers.coalitionId, coalitionId), eq(loyaltyCoalitionMembers.businessId, s.businessId)));
      return parsed.data;
    });
  }

  async activate(businessId: string, userId: string, coalitionId: string) {
    await assertOwner(this.db, userId, businessId);
    return this.db.transaction(async (tx) => {
      const [c] = await tx.select().from(loyaltyCoalitions).where(and(eq(loyaltyCoalitions.id, coalitionId), eq(loyaltyCoalitions.ownerBusinessId, businessId))).for('update').limit(1);
      if (!c) throw new AppError('Coalition not found.', 404, 'COALITION_NOT_FOUND');
      const members = await tx.select().from(loyaltyCoalitionMembers).where(and(eq(loyaltyCoalitionMembers.coalitionId, coalitionId), eq(loyaltyCoalitionMembers.state, 'consented')));
      const total = members.reduce((sum, m) => sum + (m.shareBps ?? 0), 0);
      if (members.length < 2 || total !== 10_000 || members.some((m) => m.shareBps === null)) throw new AppError('Two or more consenting members with shares totalling 100% are required.', 409, 'COALITION_NOT_READY');
      const [done] = await tx.update(loyaltyCoalitions).set({ status: 'active' }).where(eq(loyaltyCoalitions.id, coalitionId)).returning();
      return done!;
    });
  }

  /** Records each consenting member's share of a stated liability amount, once per allocation key. Idempotent; moves no money. */
  async allocate(businessId: string, userId: string, coalitionId: string, input: { allocationKey: string; totalMinor: number; currency: string }) {
    await assertOwner(this.db, userId, businessId);
    return this.db.transaction(async (tx) => {
      const [c] = await tx.select().from(loyaltyCoalitions).where(and(eq(loyaltyCoalitions.id, coalitionId), eq(loyaltyCoalitions.ownerBusinessId, businessId))).for('update').limit(1);
      if (!c) throw new AppError('Coalition not found.', 404, 'COALITION_NOT_FOUND');
      if (c.status !== 'active') throw new AppError('The coalition is not active.', 409, 'COALITION_NOT_ACTIVE');
      const prior = await tx.select().from(loyaltyCoalitionLiabilityEntries).where(and(eq(loyaltyCoalitionLiabilityEntries.coalitionId, coalitionId), eq(loyaltyCoalitionLiabilityEntries.allocationKey, input.allocationKey)));
      if (prior.length > 0) return prior;
      const members = await tx.select().from(loyaltyCoalitionMembers).where(and(eq(loyaltyCoalitionMembers.coalitionId, coalitionId), eq(loyaltyCoalitionMembers.state, 'consented')));
      const shares = members.map((m) => ({ businessId: m.businessId, shareBps: m.shareBps ?? 0 }));
      if (shares.reduce((s, x) => s + x.shareBps, 0) !== 10_000) throw new AppError('The agreed shares do not total 100%.', 409, 'COALITION_NOT_READY');
      const parts = allocateLiability(input.totalMinor, shares);
      return tx.insert(loyaltyCoalitionLiabilityEntries).values(parts.map((p) => ({
        coalitionId, businessId: p.businessId, allocationKey: input.allocationKey, amountMinor: p.amountMinor, currency: input.currency, totalMinor: input.totalMinor,
        shareBps: shares.find((s) => s.businessId === p.businessId)!.shareBps, createdBy: userId,
      }))).returning();
    });
  }

  /** Only the caller's OWN liability entries; another member's amounts are never returned. */
  ownEntries(businessId: string, coalitionId: string) {
    return this.db.select().from(loyaltyCoalitionLiabilityEntries).where(and(eq(loyaltyCoalitionLiabilityEntries.coalitionId, coalitionId), eq(loyaltyCoalitionLiabilityEntries.businessId, businessId)));
  }

  /** Coalitions this business owns or belongs to, with its own membership state. */
  async mine(businessId: string) {
    return this.db.select({ id: loyaltyCoalitions.id, name: loyaltyCoalitions.name, status: loyaltyCoalitions.status, ownerBusinessId: loyaltyCoalitions.ownerBusinessId, state: loyaltyCoalitionMembers.state, shareBps: loyaltyCoalitionMembers.shareBps })
      .from(loyaltyCoalitionMembers).innerJoin(loyaltyCoalitions, eq(loyaltyCoalitions.id, loyaltyCoalitionMembers.coalitionId)).where(eq(loyaltyCoalitionMembers.businessId, businessId));
  }

  /** Cross-business redemption and financial settlement are disabled until the Owner approves the governing rules. There is no code path that performs them. */
  redeemAcrossBusinesses(): never {
    throw new AppError('Cross-business redemption and settlement are disabled pending Owner approval.', 403, 'COALITION_REDEMPTION_DISABLED');
  }
}
