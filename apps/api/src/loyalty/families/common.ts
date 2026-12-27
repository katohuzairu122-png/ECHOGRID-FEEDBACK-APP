import { and, eq, sql } from 'drizzle-orm';
import { FAMILY_FUNDING_ACCEPTANCE_VERSION, cashbackConfigSchema, referralConfigSchema, type RestrictedFamily } from '@echo-grid-feedback/shared-types';
import { z } from 'zod';
import type { Database } from '../../db/client';
import { loyaltyFamilySettings, roles, userBusinessRoles } from '../../db/schema';
import { AppError } from '../../lib/errors';

export type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
export type Executor = Database | Tx;

/** Only the business Owner (system role, business-wide) may activate a family or approve a transition. Re-read from the database on every call. */
export async function assertOwner(db: Executor, userId: string, businessId: string, code = 'FAMILY_OWNER_REQUIRED'): Promise<void> {
  const [grant] = await db.select({ id: userBusinessRoles.id }).from(userBusinessRoles)
    .innerJoin(roles, eq(roles.id, userBusinessRoles.roleId))
    .where(and(eq(userBusinessRoles.userId, userId), eq(userBusinessRoles.businessId, businessId), sql`${userBusinessRoles.branchId} IS NULL`, eq(roles.name, 'Owner'), eq(roles.isSystem, true)))
    .limit(1);
  if (!grant) throw new AppError('Only the business Owner can do this.', 403, code);
}

const noConfig = z.strictObject({});
const subscriptionSettings = z.strictObject({ graceDays: z.number().int().min(0).max(30).default(0) });
export const FAMILY_CONFIG_SCHEMAS = { referral: referralConfigSchema, cashback: cashbackConfigSchema, subscription: subscriptionSettings, coalition: noConfig } as const;

export class FamilySettingsService {
  constructor(private readonly db: Database) {}

  async get(businessId: string, family: RestrictedFamily) {
    const [row] = await this.db.select().from(loyaltyFamilySettings).where(and(eq(loyaltyFamilySettings.businessId, businessId), eq(loyaltyFamilySettings.family, family))).limit(1);
    return row ?? null;
  }

  /** Saves the configuration as a DRAFT (or keeps an active family's status when its rules are edited: editing an active family pauses it so the new rules need a fresh acceptance). */
  async save(businessId: string, userId: string, family: RestrictedFamily, input: unknown) {
    const parsed = FAMILY_CONFIG_SCHEMAS[family].safeParse(input);
    if (!parsed.success) throw new AppError('The configuration is not valid.', 422, 'FAMILY_CONFIG_INVALID');
    const now = new Date();
    const [row] = await this.db.insert(loyaltyFamilySettings)
      .values({ businessId, family, config: parsed.data, status: 'draft', updatedBy: userId })
      .onConflictDoUpdate({ target: [loyaltyFamilySettings.businessId, loyaltyFamilySettings.family], set: { config: parsed.data, status: 'draft', acceptedVersion: null, activatedBy: null, activatedAt: null, updatedBy: userId, updatedAt: now } })
      .returning();
    return row!;
  }

  async activate(businessId: string, userId: string, family: RestrictedFamily, accept: string | undefined) {
    if (accept !== FAMILY_FUNDING_ACCEPTANCE_VERSION) throw new AppError('Accept the merchant-funding statement before activating.', 422, 'FAMILY_ACCEPTANCE_REQUIRED');
    return this.db.transaction(async (tx) => {
      await assertOwner(tx, userId, businessId);
      const [row] = await tx.select().from(loyaltyFamilySettings).where(and(eq(loyaltyFamilySettings.businessId, businessId), eq(loyaltyFamilySettings.family, family))).for('update').limit(1);
      if (!row) throw new AppError('Save the configuration first.', 409, 'FAMILY_NOT_CONFIGURED');
      if (row.status === 'active') return row;
      const now = new Date();
      const [done] = await tx.update(loyaltyFamilySettings).set({ status: 'active', acceptedVersion: FAMILY_FUNDING_ACCEPTANCE_VERSION, activatedBy: userId, activatedAt: now, updatedAt: now }).where(eq(loyaltyFamilySettings.id, row.id)).returning();
      return done!;
    });
  }

  async pause(businessId: string, userId: string, family: RestrictedFamily) {
    return this.db.transaction(async (tx) => {
      await assertOwner(tx, userId, businessId);
      const [row] = await tx.update(loyaltyFamilySettings).set({ status: 'paused', updatedAt: new Date(), updatedBy: userId })
        .where(and(eq(loyaltyFamilySettings.businessId, businessId), eq(loyaltyFamilySettings.family, family), eq(loyaltyFamilySettings.status, 'active'))).returning();
      if (!row) throw new AppError('This family is not active.', 409, 'FAMILY_NOT_ACTIVE');
      return row;
    });
  }

  /** The active configuration, parsed; 409 unless the family is active (a draft or paused family issues nothing). */
  async requireActive<F extends RestrictedFamily>(businessId: string, family: F, executor: Executor = this.db): Promise<z.infer<(typeof FAMILY_CONFIG_SCHEMAS)[F]>> {
    const [row] = await executor.select().from(loyaltyFamilySettings).where(and(eq(loyaltyFamilySettings.businessId, businessId), eq(loyaltyFamilySettings.family, family))).limit(1);
    if (!row || row.status !== 'active') throw new AppError('This loyalty family is not active for the business.', 409, 'FAMILY_NOT_ACTIVE');
    return FAMILY_CONFIG_SCHEMAS[family].parse(row.config) as z.infer<(typeof FAMILY_CONFIG_SCHEMAS)[F]>;
  }
}

/** Per-(business, key) serialisation inside a transaction. */
export async function lockKey(tx: Tx, scope: string, key: string): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${scope + ':' + key}, 0))`);
}
