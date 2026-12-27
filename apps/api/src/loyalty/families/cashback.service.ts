import { and, eq, sql } from 'drizzle-orm';
import { computeCashbackMinor } from '@echo-grid-feedback/shared-types';
import type { Database } from '../../db/client';
import { businesses, loyaltyAccounts, loyaltyCashbackLedger } from '../../db/schema';
import { AppError } from '../../lib/errors';
import { FamilySettingsService, lockKey, type Executor, type Tx } from './common';

type Entry = typeof loyaltyCashbackLedger.$inferSelect;

/**
 * D12-MASTER-R02D: merchant-funded, NON-WITHDRAWABLE store credit. It is an append-only ledger (a database trigger refuses UPDATE and DELETE); a reversal is a new
 * opposite entry, never an edit. Redemption can never exceed the balance, enforced under a per-customer lock. No path here pays money out or moves funds: the
 * credit is only an amount the merchant honours at its own till. Idempotency keys make every write safe to retry.
 */
export class CashbackService {
  private readonly settings: FamilySettingsService;
  constructor(private readonly db: Database) { this.settings = new FamilySettingsService(db); }

  private async currency(ex: Executor, businessId: string): Promise<string> {
    const [b] = await ex.select({ currency: businesses.defaultCurrency }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
    if (!b) throw new AppError('Business not found.', 404, 'BUSINESS_NOT_FOUND');
    return b.currency;
  }
  private async requireMember(ex: Executor, businessId: string, customerId: string): Promise<void> {
    const [a] = await ex.select({ id: loyaltyAccounts.id }).from(loyaltyAccounts).where(and(eq(loyaltyAccounts.businessId, businessId), eq(loyaltyAccounts.customerId, customerId), eq(loyaltyAccounts.status, 'active'))).limit(1);
    if (!a) throw new AppError('The customer is not a member of this business.', 422, 'CASHBACK_NOT_MEMBER');
  }
  private async balanceIn(ex: Executor, businessId: string, customerId: string): Promise<number> {
    const [row] = await ex.select({ total: sql<number>`COALESCE(SUM(${loyaltyCashbackLedger.amountMinor}), 0)::int` }).from(loyaltyCashbackLedger).where(and(eq(loyaltyCashbackLedger.businessId, businessId), eq(loyaltyCashbackLedger.customerId, customerId)));
    return row?.total ?? 0;
  }
  private async existing(ex: Executor, businessId: string, key: string): Promise<Entry | undefined> {
    const [row] = await ex.select().from(loyaltyCashbackLedger).where(and(eq(loyaltyCashbackLedger.businessId, businessId), eq(loyaltyCashbackLedger.idempotencyKey, key))).limit(1);
    return row;
  }

  balance(businessId: string, customerId: string) { return this.balanceIn(this.db, businessId, customerId); }

  async accrue(businessId: string, userId: string, input: { customerId: string; purchaseMinor: number; reference?: string | undefined; idempotencyKey: string }): Promise<Entry | null> {
    const config = await this.settings.requireActive(businessId, 'cashback');
    const amount = computeCashbackMinor(input.purchaseMinor, config);
    return this.db.transaction(async (tx) => {
      await lockKey(tx, `cashback:${businessId}`, input.customerId);
      const prior = await this.existing(tx, businessId, input.idempotencyKey);
      if (prior) return prior;
      if (amount <= 0) return null;
      await this.requireMember(tx, businessId, input.customerId);
      const [row] = await tx.insert(loyaltyCashbackLedger).values({ businessId, customerId: input.customerId, entryType: 'accrual', amountMinor: amount, currency: await this.currency(tx, businessId), reference: input.reference ?? null, idempotencyKey: input.idempotencyKey, createdBy: userId }).returning();
      return row!;
    });
  }

  async redeem(businessId: string, userId: string, input: { customerId: string; amountMinor: number; reference?: string | undefined; idempotencyKey: string }): Promise<Entry> {
    await this.settings.requireActive(businessId, 'cashback');
    return this.db.transaction(async (tx) => {
      await lockKey(tx, `cashback:${businessId}`, input.customerId);
      const prior = await this.existing(tx, businessId, input.idempotencyKey);
      if (prior) return prior;
      if ((await this.balanceIn(tx, businessId, input.customerId)) < input.amountMinor) throw new AppError('The credit balance is not enough.', 422, 'CASHBACK_INSUFFICIENT_BALANCE');
      const [row] = await tx.insert(loyaltyCashbackLedger).values({ businessId, customerId: input.customerId, entryType: 'redemption', amountMinor: -input.amountMinor, currency: await this.currency(tx, businessId), reference: input.reference ?? null, idempotencyKey: input.idempotencyKey, createdBy: userId }).returning();
      return row!;
    });
  }

  /** Reverses one entry with an opposite entry. A reversed accrual cannot push the balance below zero. */
  async reverse(businessId: string, userId: string, input: { entryId: string; idempotencyKey: string }): Promise<Entry> {
    return this.db.transaction(async (tx: Tx) => {
      const prior = await this.existing(tx, businessId, input.idempotencyKey);
      if (prior) return prior;
      const [original] = await tx.select().from(loyaltyCashbackLedger).where(and(eq(loyaltyCashbackLedger.id, input.entryId), eq(loyaltyCashbackLedger.businessId, businessId))).limit(1);
      if (!original) throw new AppError('Entry not found.', 404, 'CASHBACK_ENTRY_NOT_FOUND');
      if (original.entryType === 'reversal') throw new AppError('A reversal cannot be reversed.', 422, 'CASHBACK_CANNOT_REVERSE_REVERSAL');
      await lockKey(tx, `cashback:${businessId}`, original.customerId);
      const [already] = await tx.select({ id: loyaltyCashbackLedger.id }).from(loyaltyCashbackLedger).where(eq(loyaltyCashbackLedger.reversesEntryId, original.id)).limit(1);
      if (already) throw new AppError('This entry was already reversed.', 409, 'CASHBACK_ALREADY_REVERSED');
      if (original.amountMinor > 0 && (await this.balanceIn(tx, businessId, original.customerId)) < original.amountMinor) throw new AppError('The credit was already used.', 422, 'CASHBACK_INSUFFICIENT_BALANCE');
      const [row] = await tx.insert(loyaltyCashbackLedger).values({ businessId, customerId: original.customerId, entryType: 'reversal', amountMinor: -original.amountMinor, currency: original.currency, reversesEntryId: original.id, idempotencyKey: input.idempotencyKey, createdBy: userId }).returning();
      return row!;
    });
  }

  /** Liability monitoring: what the merchant currently owes in store credit (sum of customer balances above zero), accrued and redeemed totals. Read only. */
  async liability(businessId: string) {
    const [row] = await this.db.select({
      accrued: sql<number>`COALESCE(SUM(${loyaltyCashbackLedger.amountMinor}) FILTER (WHERE ${loyaltyCashbackLedger.entryType} = 'accrual'), 0)::int`,
      redeemed: sql<number>`COALESCE(-SUM(${loyaltyCashbackLedger.amountMinor}) FILTER (WHERE ${loyaltyCashbackLedger.entryType} = 'redemption'), 0)::int`,
      outstanding: sql<number>`COALESCE(SUM(${loyaltyCashbackLedger.amountMinor}), 0)::int`,
      customers: sql<number>`COUNT(DISTINCT ${loyaltyCashbackLedger.customerId})::int`,
    }).from(loyaltyCashbackLedger).where(eq(loyaltyCashbackLedger.businessId, businessId));
    return { currency: await this.currency(this.db, businessId), ...row! };
  }
}
