import { and, asc, desc, eq, inArray, lte, sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { businessVerifications, businessVerificationEvents, businessVerificationEvidence } from '../db/schema/business-verification';
import { businesses } from '../db/schema/businesses';
import { users } from '../db/schema/users';
import { userBusinessRoles } from '../db/schema/user-business-roles';
import { auditLog } from '../db/schema/audit-log';
import { AppError } from '../lib/errors';
import {
  DECISIONS_REQUIRING_REASON, ENTITY_TYPES, VERIFICATION_VALID_DAYS, effectiveState, missingDocumentTypes, requiredDocumentTypes, transitionTarget,
  type DocumentType, type EntityType, type VerificationDecision, type VerificationReasonCode, type VerificationState,
} from './verification-lifecycle';

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
export type VerificationActor = { userId: string; ipAddress?: string | null; userAgent?: string | null };

const notFound = () => new AppError('Business not found.', 404, 'VERIFICATION_NOT_FOUND');
const conflict = (code: string, message: string) => new AppError(message, 409, code);
const day = 24 * 60 * 60 * 1000;

export type VerificationStatus = { state: VerificationState; storedState: VerificationState; version: number; verifiedAt: Date | null; expiresAt: Date | null; reviewDueAt: Date | null };

/** Reads the single authoritative state. A business with no record is `unverified`. An expired verification reads as `under_review` (never verified) until the sweep records it. */
export async function readVerificationStatus(db: Database | Tx, businessId: string, now = new Date()): Promise<VerificationStatus> {
  const [row] = await db.select().from(businessVerifications).where(eq(businessVerifications.businessId, businessId)).limit(1);
  if (!row) return { state: 'unverified', storedState: 'unverified', version: 0, verifiedAt: null, expiresAt: null, reviewDueAt: null };
  const stored = row.state as VerificationState;
  return { state: effectiveState(stored, row.expiresAt, now), storedState: stored, version: row.version, verifiedAt: row.verifiedAt, expiresAt: row.expiresAt, reviewDueAt: row.reviewDueAt };
}

export class BusinessVerificationService {
  constructor(private readonly db: Database) {}

  /** The business's own view: state, requirements for what it has declared, its documents (metadata only) and a history without internal reviewer notes. */
  async getForBusiness(businessId: string, now = new Date()) {
    const status = await readVerificationStatus(this.db, businessId, now);
    const [row] = await this.db.select().from(businessVerifications).where(eq(businessVerifications.businessId, businessId)).limit(1);
    const entityType = (row?.entityType ?? null) as EntityType | null;
    const countryCode = row?.countryCode ?? null;
    const evidence = await this.db.select({
      id: businessVerificationEvidence.id, documentType: businessVerificationEvidence.documentType, status: businessVerificationEvidence.status,
      contentType: businessVerificationEvidence.contentType, byteSize: businessVerificationEvidence.byteSize, createdAt: businessVerificationEvidence.createdAt,
    }).from(businessVerificationEvidence).where(and(eq(businessVerificationEvidence.businessId, businessId), inArray(businessVerificationEvidence.status, ['pending', 'ready']))).orderBy(asc(businessVerificationEvidence.createdAt));
    const history = await this.db.select({
      decision: businessVerificationEvents.decision, previousState: businessVerificationEvents.previousState, newState: businessVerificationEvents.newState,
      reasonCode: businessVerificationEvents.reasonCode, createdAt: businessVerificationEvents.createdAt,
    }).from(businessVerificationEvents).where(eq(businessVerificationEvents.businessId, businessId)).orderBy(desc(businessVerificationEvents.createdAt)).limit(50);
    return {
      status: { state: status.state, expiresAt: status.expiresAt, reviewDueAt: status.reviewDueAt, version: status.version },
      declared: { entityType, countryCode },
      requiredDocuments: entityType && countryCode ? requiredDocumentTypes(entityType, countryCode) : null,
      evidence, history,
    };
  }

  /**
   * Internal registration of a private document's METADATA (the upload path, once storage is bound, calls this after the bytes are validated and stored).
   * There is deliberately no public route that accepts a caller-chosen storage key.
   */
  async registerEvidence(input: { businessId: string; createdBy: string; documentType: DocumentType; countryCode?: string | null; storageKey: string; contentType: string; byteSize: number; sha256: string; ready?: boolean }) {
    const [row] = await this.db.insert(businessVerificationEvidence).values({
      businessId: input.businessId, createdBy: input.createdBy, documentType: input.documentType, countryCode: input.countryCode ?? null,
      storageKey: input.storageKey, contentType: input.contentType, byteSize: input.byteSize, sha256: input.sha256,
      status: input.ready ? 'ready' : 'pending', readyAt: input.ready ? new Date() : null,
    }).returning({ id: businessVerificationEvidence.id });
    return row!;
  }

  /** Marks an evidence row ready (bytes stored) or removed (bytes deleted / store failed). Business-scoped: another business's row is never touched. */
  async setEvidenceStatus(businessId: string, evidenceId: string, status: 'ready' | 'removed') {
    const [row] = await this.db.update(businessVerificationEvidence)
      .set(status === 'ready' ? { status, readyAt: new Date() } : { status, removedAt: new Date() })
      .where(and(eq(businessVerificationEvidence.id, evidenceId), eq(businessVerificationEvidence.businessId, businessId)))
      .returning({ id: businessVerificationEvidence.id });
    if (!row) throw new AppError('Document not found.', 404, 'VERIFICATION_EVIDENCE_NOT_FOUND');
    return row;
  }

  /** A ready document for platform review, addressed by BOTH business and document id. */
  async readyEvidence(businessId: string, evidenceId: string) {
    const [row] = await this.db.select().from(businessVerificationEvidence)
      .where(and(eq(businessVerificationEvidence.id, evidenceId), eq(businessVerificationEvidence.businessId, businessId), eq(businessVerificationEvidence.status, 'ready'))).limit(1);
    if (!row) throw new AppError('Document not found.', 404, 'VERIFICATION_EVIDENCE_NOT_FOUND');
    return row;
  }

  /** The business asks for verification. Needs: a verified account email for the requester, the evidence its entity type and country require, and a state that allows submitting. */
  async submit(businessId: string, actor: VerificationActor, input: { entityType: string; countryCode: string; evidenceIds: string[]; expectedVersion?: number | undefined }, now = new Date()) {
    if (!(ENTITY_TYPES as readonly string[]).includes(input.entityType)) throw new AppError('Unsupported entity type.', 422, 'VERIFICATION_ENTITY_INVALID');
    const countryCode = input.countryCode.trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(countryCode)) throw new AppError('A two-letter country code is required.', 422, 'VERIFICATION_COUNTRY_INVALID');
    const entityType = input.entityType as EntityType;
    const evidenceIds = [...new Set(input.evidenceIds)];
    return this.db.transaction(async (tx) => {
      const [user] = await tx.select({ email: users.email, verifiedAt: users.emailVerifiedAt }).from(users).where(eq(users.id, actor.userId)).limit(1);
      if (!user?.email || !user.verifiedAt) throw new AppError('A verified account email is required before requesting business verification.', 403, 'VERIFICATION_CONTACT_UNVERIFIED');
      const docs = evidenceIds.length === 0 ? [] : await tx.select().from(businessVerificationEvidence)
        .where(and(inArray(businessVerificationEvidence.id, evidenceIds), eq(businessVerificationEvidence.businessId, businessId), eq(businessVerificationEvidence.status, 'ready')));
      if (docs.length !== evidenceIds.length) throw new AppError('Every document must belong to this business and be ready.', 422, 'VERIFICATION_EVIDENCE_INVALID');
      const missing = missingDocumentTypes(entityType, countryCode, docs.map((d) => d.documentType as DocumentType));
      if (missing.length > 0) throw new AppError('Required verification documents are missing.', 422, 'VERIFICATION_EVIDENCE_MISSING', { missing });
      return this.apply(tx, businessId, 'submit', { kind: 'business', userId: actor.userId }, { evidenceRefs: evidenceIds, ...(input.expectedVersion === undefined ? {} : { expectedVersion: input.expectedVersion }), declared: { entityType, countryCode } }, actor, now);
    });
  }

  /** A platform administrator's decision. Separation of duties: never a member of the business and never the person who submitted the request. */
  async decide(businessId: string, actor: VerificationActor, decision: VerificationDecision, input: { reasonCode?: VerificationReasonCode | null; reasonNote?: string | null; expectedVersion?: number | undefined }, now = new Date()) {
    if (decision === 'submit' || decision === 'expire') throw new AppError('That decision is not available to an administrator.', 422, 'VERIFICATION_DECISION_INVALID');
    return this.db.transaction(async (tx) => {
      const [member] = await tx.select({ id: userBusinessRoles.id }).from(userBusinessRoles).where(and(eq(userBusinessRoles.userId, actor.userId), eq(userBusinessRoles.businessId, businessId))).limit(1);
      if (member) throw new AppError('You cannot review a business you belong to.', 403, 'VERIFICATION_SELF_REVIEW_DENIED');
      const [lastSubmit] = await tx.select({ actor: businessVerificationEvents.actorUserId }).from(businessVerificationEvents)
        .where(and(eq(businessVerificationEvents.businessId, businessId), eq(businessVerificationEvents.decision, 'submit'))).orderBy(desc(businessVerificationEvents.createdAt)).limit(1);
      if (lastSubmit?.actor === actor.userId) throw new AppError('The reviewer must differ from the requester.', 403, 'VERIFICATION_SELF_REVIEW_DENIED');
      let evidenceRefs: string[] = [];
      if (decision === 'verify') evidenceRefs = await this.assertVerifiable(tx, businessId);
      return this.apply(tx, businessId, decision, { kind: 'platform_admin', userId: actor.userId }, {
        evidenceRefs, reasonCode: input.reasonCode ?? null, reasonNote: input.reasonNote?.trim() || null, ...(input.expectedVersion === undefined ? {} : { expectedVersion: input.expectedVersion }),
      }, actor, now);
    });
  }

  /** `verify` needs the declared entity and country, the last submission's documents still ready, and every required type present. Returns the evidence ids relied on. */
  private async assertVerifiable(tx: Tx, businessId: string): Promise<string[]> {
    const [row] = await tx.select().from(businessVerifications).where(eq(businessVerifications.businessId, businessId)).limit(1);
    const [submit] = await tx.select({ refs: businessVerificationEvents.evidenceRefs }).from(businessVerificationEvents)
      .where(and(eq(businessVerificationEvents.businessId, businessId), eq(businessVerificationEvents.decision, 'submit'))).orderBy(desc(businessVerificationEvents.createdAt)).limit(1);
    const ids = (submit?.refs as string[] | undefined) ?? [];
    if (!row?.entityType || !row.countryCode || ids.length === 0) throw new AppError('There is no complete submission to verify.', 409, 'VERIFICATION_SUBMISSION_MISSING');
    const docs = await tx.select().from(businessVerificationEvidence).where(and(inArray(businessVerificationEvidence.id, ids), eq(businessVerificationEvidence.businessId, businessId), eq(businessVerificationEvidence.status, 'ready')));
    const missing = missingDocumentTypes(row.entityType as EntityType, row.countryCode, docs.map((d) => d.documentType as DocumentType));
    if (docs.length !== ids.length || missing.length > 0) throw new AppError('The submitted documents are no longer complete.', 409, 'VERIFICATION_EVIDENCE_MISSING', { missing });
    return ids;
  }

  /** The one place a state changes: lock the row, check the transition and version, write state and an append-only event, and audit, in one transaction. */
  private async apply(tx: Tx, businessId: string, decision: VerificationDecision, who: { kind: 'business' | 'platform_admin' | 'system'; userId: string | null },
    input: { evidenceRefs: string[]; reasonCode?: string | null; reasonNote?: string | null; expectedVersion?: number | undefined; declared?: { entityType: EntityType; countryCode: string } }, actor: VerificationActor | null, now: Date) {
    const [biz] = await tx.select({ id: businesses.id }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
    if (!biz) throw notFound();
    await tx.insert(businessVerifications).values({ businessId }).onConflictDoNothing();
    const rows = await tx.execute<{ state: string; version: number }>(sql`SELECT state, version FROM business_verifications WHERE business_id = ${businessId} FOR UPDATE`);
    const current = (rows as unknown as { rows?: Array<{ state: string; version: number }> }).rows?.[0] ?? (rows as unknown as Array<{ state: string; version: number }>)[0]!;
    if (input.expectedVersion !== undefined && input.expectedVersion !== current.version) throw conflict('VERIFICATION_VERSION_CONFLICT', 'The verification changed since you loaded it.');
    const from = current.state as VerificationState;
    const to = transitionTarget(from, decision);
    if (!to) throw conflict('VERIFICATION_TRANSITION_NOT_ALLOWED', `A ${from} business cannot take the ${decision} decision.`);
    if (DECISIONS_REQUIRING_REASON.has(decision) && !input.reasonCode) throw new AppError('A decision reason is required.', 422, 'VERIFICATION_REASON_REQUIRED');
    const expiresAt = to === 'verified' ? new Date(now.getTime() + VERIFICATION_VALID_DAYS * day) : null;
    const reviewDueAt = to === 'verified' ? new Date(now.getTime() + (VERIFICATION_VALID_DAYS - 30) * day) : null;
    await tx.update(businessVerifications).set({
      state: to, version: current.version + 1, updatedAt: now,
      ...(input.declared ? { entityType: input.declared.entityType, countryCode: input.declared.countryCode } : {}),
      verifiedAt: to === 'verified' ? now : (to === 'rejected' || to === 'revoked' || to === 'restricted' ? null : undefined),
      expiresAt, reviewDueAt,
    }).where(eq(businessVerifications.businessId, businessId));
    const [event] = await tx.insert(businessVerificationEvents).values({
      businessId, decision, previousState: from, newState: to, actorKind: who.kind, actorUserId: who.userId,
      reasonCode: input.reasonCode ?? null, reasonNote: input.reasonNote ?? null, evidenceRefs: input.evidenceRefs, reviewDueAt, expiresAt, createdAt: now,
    }).returning({ id: businessVerificationEvents.id });
    await tx.insert(auditLog).values({
      businessId, actorUserId: who.userId, action: `business_verification.${decision}`, entityType: 'business_verification', entityId: event!.id,
      metadata: { previousState: from, newState: to, reasonCode: input.reasonCode ?? null, actorRole: who.kind }, ipAddress: actor?.ipAddress ?? null, userAgent: actor?.userAgent ?? null,
    });
    return { state: to, previousState: from, version: current.version + 1, expiresAt, eventId: event!.id };
  }

  /** Platform queue: submitted and in-review requests, oldest first. */
  /** NOTIFY-01B: exact outstanding workload, not unread receipts. Same states as the review queue, without its 200-row cap or personal data. */
  async reviewQueueCount(): Promise<number> {
    const [row] = await this.db.select({ pending: sql<number>`count(*)::int` })
      .from(businessVerifications).innerJoin(businesses, eq(businesses.id, businessVerifications.businessId))
      .where(inArray(businessVerifications.state, ['pending', 'under_review']));
    return row!.pending;
  }

  async reviewQueue() {
    return this.db.select({
      businessId: businessVerifications.businessId, state: businessVerifications.state, entityType: businessVerifications.entityType, countryCode: businessVerifications.countryCode,
      updatedAt: businessVerifications.updatedAt, name: businesses.name,
    }).from(businessVerifications).innerJoin(businesses, eq(businesses.id, businessVerifications.businessId))
      .where(inArray(businessVerifications.state, ['pending', 'under_review'])).orderBy(asc(businessVerifications.updatedAt)).limit(200);
  }

  /** Platform detail: state, declared context, document METADATA (never a storage key or URL), and the full decision history including reasons. */
  async detailForReview(businessId: string, now = new Date()) {
    const [biz] = await this.db.select({ id: businesses.id, name: businesses.name, legalName: businesses.legalName }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
    if (!biz) throw notFound();
    const own = await this.getForBusiness(businessId, now);
    const events = await this.db.select().from(businessVerificationEvents).where(eq(businessVerificationEvents.businessId, businessId)).orderBy(desc(businessVerificationEvents.createdAt)).limit(100);
    return { business: biz, ...own, events: events.map((e) => ({ id: e.id, decision: e.decision, previousState: e.previousState, newState: e.newState, actorKind: e.actorKind, actorUserId: e.actorUserId, reasonCode: e.reasonCode, reasonNote: e.reasonNote, evidenceRefs: e.evidenceRefs, createdAt: e.createdAt })) };
  }

  /** Records the `expire` decision for every verification past its expiry (system actor). Returns how many were recorded. Idempotent. */
  async sweepExpired(now = new Date()): Promise<number> {
    const due = await this.db.select({ businessId: businessVerifications.businessId }).from(businessVerifications)
      .where(and(eq(businessVerifications.state, 'verified'), lte(businessVerifications.expiresAt, now))).limit(500);
    let n = 0;
    for (const { businessId } of due) {
      try {
        await this.db.transaction((tx) => this.apply(tx, businessId, 'expire', { kind: 'system', userId: null }, { evidenceRefs: [], reasonCode: 'verification_expired' }, null, now));
        n += 1;
      } catch (e) {
        if (!(e instanceof AppError && e.code === 'VERIFICATION_TRANSITION_NOT_ALLOWED')) throw e;
      }
    }
    return n;
  }
}

/** Cron entry: records the `expire` decision for lapsed verifications. A no-op where the verification tables are not yet migrated. */
export async function sweepExpiredVerifications(db: Database, now = new Date()): Promise<number> {
  try {
    return await new BusinessVerificationService(db).sweepExpired(now);
  } catch (e) {
    const err = e as { code?: string; cause?: { code?: string } };
    if (err?.code === '42P01' || err?.cause?.code === '42P01') return 0;
    throw e;
  }
}
