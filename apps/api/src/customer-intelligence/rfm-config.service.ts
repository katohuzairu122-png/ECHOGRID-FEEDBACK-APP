/**
 * CONT-04: persistence and evaluation for RFM segmentation (CCP-07 pure module + business_rfm_configs, migration 0125).
 * - A configuration is validated by the pure `validateRfmConfig` before it is stored; it is immutable once stored, versioned per business, and exactly
 *   one version can be active. There are no built-in thresholds: without an active configuration there is no segmentation.
 * - Evaluation reads CONFIRMED purchases of THIS business only (refunded/reversed rows are excluded in SQL and again by the pure classifier; a QR scan
 *   is not a purchase) and classifies them as of a caller-supplied instant. Nothing is written by evaluation.
 */
import { and, desc, eq, gte, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { businesses } from '../db/schema/businesses';
import { businessRfmConfigs } from '../db/schema/business-rfm-configs';
import { loyaltyPurchaseEvents } from '../db/schema/loyalty-purchase-events';
import { businessCustomerMemberships } from '../db/schema/business-customer-memberships';
import { AppError } from '../lib/errors';
import { RFM_SEGMENTS, RfmConfigError, classifyCustomer, validateRfmConfig, type PurchaseFact, type RfmConfig, type RfmResult, type RfmSegment } from './rfm';

export const RFM_EVALUATION_ROW_CAP = 100_000;
const DAY_MS = 86_400_000;

export type RfmConfigRow = typeof businessRfmConfigs.$inferSelect;

/** Deterministic JSON: object keys sorted, so equal configurations always hash equally. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value as object).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export async function hashConfig(config: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalJson(config));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Validates unknown input as an RFM configuration, mapping failures to a 422. The stored `version` field is the business's own label and is kept. */
export function parseRfmConfig(input: unknown): RfmConfig {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new AppError('The RFM configuration must be an object.', 422, 'RFM_CONFIG_INVALID');
  try {
    const config = input as RfmConfig;
    validateRfmConfig(config);
    return config;
  } catch (error) {
    if (error instanceof RfmConfigError) throw new AppError(error.message, 422, 'RFM_CONFIG_INVALID');
    throw new AppError('The RFM configuration is not valid.', 422, 'RFM_CONFIG_INVALID');
  }
}

export interface RfmDistribution { asOf: Date; configId: string | null; counts: Record<RfmSegment, number>; customers: number }
export interface RfmCustomerSegment { membershipId: string; customerId: string; result: Omit<RfmResult, 'monetaryMinor'> & { monetary: string } }

const minorToDecimal = (m: bigint): string => `${m / 1000n}.${(m % 1000n).toString().padStart(3, '0')}`;

export class RfmConfigService {
  constructor(private readonly db: Db) {}

  async list(businessId: string): Promise<RfmConfigRow[]> {
    return this.db.select().from(businessRfmConfigs).where(eq(businessRfmConfigs.businessId, businessId)).orderBy(desc(businessRfmConfigs.version));
  }

  async get(businessId: string, id: string): Promise<RfmConfigRow> {
    const [row] = await this.db.select().from(businessRfmConfigs).where(and(eq(businessRfmConfigs.id, id), eq(businessRfmConfigs.businessId, businessId))).limit(1);
    if (!row) throw new AppError('RFM configuration not found.', 404, 'NOT_FOUND');
    return row;
  }

  async active(businessId: string): Promise<RfmConfigRow | null> {
    const [row] = await this.db.select().from(businessRfmConfigs).where(and(eq(businessRfmConfigs.businessId, businessId), eq(businessRfmConfigs.status, 'active'))).limit(1);
    return row ?? null;
  }

  /** Stores a validated configuration as the next draft version. */
  async createDraft(businessId: string, actorUserId: string, input: unknown): Promise<RfmConfigRow> {
    const config = parseRfmConfig(input);
    const hash = await hashConfig(config);
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT id FROM ${businesses} WHERE id = ${businessId} FOR UPDATE`);
      const [latest] = await tx.select({ v: businessRfmConfigs.version }).from(businessRfmConfigs).where(eq(businessRfmConfigs.businessId, businessId)).orderBy(desc(businessRfmConfigs.version)).limit(1);
      const [row] = await tx.insert(businessRfmConfigs).values({ businessId, version: (latest?.v ?? 0) + 1, config: config as unknown as Record<string, unknown>, configHash: hash, status: 'draft', createdBy: actorUserId }).returning();
      return row!;
    });
  }

  /** Activates a draft, archiving the previously active version in the same transaction. */
  async activate(businessId: string, id: string): Promise<RfmConfigRow> {
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT id FROM ${businesses} WHERE id = ${businessId} FOR UPDATE`);
      const [row] = await tx.select().from(businessRfmConfigs).where(and(eq(businessRfmConfigs.id, id), eq(businessRfmConfigs.businessId, businessId))).limit(1);
      if (!row) throw new AppError('RFM configuration not found.', 404, 'NOT_FOUND');
      if (row.status !== 'draft') throw new AppError('Only a draft RFM configuration can be activated.', 409, 'RFM_NOT_DRAFT');
      const now = new Date();
      await tx.update(businessRfmConfigs).set({ status: 'archived', archivedAt: now }).where(and(eq(businessRfmConfigs.businessId, businessId), eq(businessRfmConfigs.status, 'active')));
      const [activated] = await tx.update(businessRfmConfigs).set({ status: 'active', activatedAt: now }).where(eq(businessRfmConfigs.id, id)).returning();
      return activated!;
    });
  }

  /** Archives a draft or the active version. Archived versions are history and never come back. */
  async archive(businessId: string, id: string): Promise<RfmConfigRow> {
    const row = await this.get(businessId, id);
    if (row.status === 'archived') throw new AppError('Already archived.', 409, 'RFM_ALREADY_ARCHIVED');
    const [archived] = await this.db.update(businessRfmConfigs).set({ status: 'archived', archivedAt: new Date() }).where(and(eq(businessRfmConfigs.id, id), eq(businessRfmConfigs.businessId, businessId))).returning();
    return archived!;
  }

  /** Confirmed purchase facts per membership for this business, optionally limited to a look-back window. Refused above the row cap rather than truncated. */
  private async facts(businessId: string, asOf: Date, lookbackDays: number | undefined): Promise<Map<string, { customerId: string; purchases: PurchaseFact[] }>> {
    const conditions = [
      eq(loyaltyPurchaseEvents.businessId, businessId),
      eq(loyaltyPurchaseEvents.paymentStatus, 'confirmed'),
      sql`${loyaltyPurchaseEvents.occurredAt} <= ${asOf.toISOString()}`,
    ];
    if (lookbackDays !== undefined) conditions.push(gte(loyaltyPurchaseEvents.occurredAt, new Date(asOf.getTime() - lookbackDays * DAY_MS)));
    const rows = await this.db
      .select({ membershipId: loyaltyPurchaseEvents.membershipId, customerId: loyaltyPurchaseEvents.customerId, occurredAt: loyaltyPurchaseEvents.occurredAt, amount: loyaltyPurchaseEvents.qualifyingAmount })
      .from(loyaltyPurchaseEvents)
      .innerJoin(businessCustomerMemberships, and(eq(businessCustomerMemberships.id, loyaltyPurchaseEvents.membershipId), eq(businessCustomerMemberships.businessId, businessId), eq(businessCustomerMemberships.status, 'active')))
      .where(and(...conditions))
      .limit(RFM_EVALUATION_ROW_CAP + 1);
    if (rows.length > RFM_EVALUATION_ROW_CAP) throw new AppError('Too many purchases to evaluate at once. Set a look-back window.', 422, 'RFM_TOO_LARGE');
    const byMembership = new Map<string, { customerId: string; purchases: PurchaseFact[] }>();
    for (const r of rows) {
      const entry = byMembership.get(r.membershipId) ?? { customerId: r.customerId, purchases: [] };
      entry.purchases.push({ occurredAt: r.occurredAt, amount: r.amount, paymentStatus: 'confirmed' });
      byMembership.set(r.membershipId, entry);
    }
    return byMembership;
  }

  /** Segments every ACTIVE member with at least one counted purchase; nothing is stored. Active members with none are `unclassified` and not enumerated. */
  async evaluate(businessId: string, configInput: unknown, asOf: Date, configId: string | null = null): Promise<{ distribution: RfmDistribution; customers: RfmCustomerSegment[] }> {
    const config = parseRfmConfig(configInput);
    const facts = await this.facts(businessId, asOf, config.lookbackDays);
    const counts = Object.fromEntries(RFM_SEGMENTS.map((s) => [s, 0])) as Record<RfmSegment, number>;
    const customers: RfmCustomerSegment[] = [];
    for (const [membershipId, entry] of facts) {
      const r = classifyCustomer(entry.purchases, asOf, config);
      counts[r.segment] += 1;
      const { monetaryMinor, ...rest } = r;
      customers.push({ membershipId, customerId: entry.customerId, result: { ...rest, monetary: minorToDecimal(monetaryMinor) } });
    }
    return { distribution: { asOf, configId, counts, customers: customers.length }, customers };
  }

  /** Evaluates with the business's ACTIVE configuration. No active configuration means no segmentation (409), never a default. */
  async evaluateActive(businessId: string, asOf: Date) {
    const row = await this.active(businessId);
    if (!row) throw new AppError('No active RFM configuration. Segments are never assumed.', 409, 'RFM_NOT_CONFIGURED');
    return this.evaluate(businessId, row.config, asOf, row.id);
  }
}
