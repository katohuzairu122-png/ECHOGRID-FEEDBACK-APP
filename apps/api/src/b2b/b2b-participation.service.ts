import { and, desc, eq, gt, inArray, isNull, or, sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { AppError } from '../lib/errors';
import { requireAuthoritativeB2bVerification } from './b2b-verification';
import { readVerificationStatus } from '../business-verification/business-verification.service';
import {
  auditLog,
  b2bModerationActions,
  b2bNotifications,
  b2bParticipationEvents,
  b2bParticipations,
  b2bTermsAcceptanceReceipts,
  b2bTermsDocuments,
  b2bTermsLifecycleEvents,
  b2bTermsVersions,
  businesses,
  permissions,
  rolePermissions,
  roles,
  userBusinessRoles,
  users,
} from '../db/schema';

/**
 * SPLIT 09 block S9-A1 (owner ruling S9-D1): B2B participation = platform enrollment + the business's acceptance of
 * owner-approved B2B terms. Enrollment remains fail-closed without approved terms.
 *
 * Fail-closed: with no active terms version (none is owner-approved yet) nothing can be accepted or enrolled.
 * The approved B2B permission model uses business-wide `b2b:manage` for terms acceptance. This is independent of
 * platform terms activation. Participation never touches loyalty, points,
 * credits, billing or customer data. B2B-ACTIVATION-01 adds `activateTerms`, reachable only while the platform
 * activation control is on (B2B_TERMS_ACTIVATION_ENABLED).
 */
export const B2B_ACCEPTANCE_ACTION = 'b2b.terms_accepted';
const RECEIPT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const REASON_MAX = 500;
export const B2B_ACCEPTANCE_AUTHORITY_KEY = 'b2b:manage';

const deny = (status: 403 | 404 | 409 | 422, code: string, message: string) =>
  new AppError(message, status, code);

/**
 * LEGAL-B2B-READINESS: text that still carries a policy-version pin slot or an engineering note is a draft, never binding terms. Activation refuses it, so
 * a version cannot go live while the Privacy Policy or Data Processing Agreement it cites has not been pinned. Counsel markers are NOT blocked here: they
 * are an Owner decision per environment (open before public launch, acceptable for staging mechanics testing).
 */
export const UNRESOLVED_PLACEHOLDER = /\[(?:PIN REQUIRED|ENGINEERING NOTE)[^\]]*\]/i;
export const hasUnresolvedPlaceholders = (text: string): boolean => UNRESOLVED_PLACEHOLDER.test(text);

export async function digestTerms(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export class B2bParticipationService {
  constructor(
    private readonly db: Database,
    private readonly requireBusinessVerification: (businessId: string) => Promise<void> = (businessId) => requireAuthoritativeB2bVerification(db, businessId),
  ) {}

  private async requireActivePlatformAdmin(tx: Pick<Database, 'query'>, userId: string) {
    const admin = await tx.query.users.findFirst({ where: eq(users.id, userId) });
    if (!admin || admin.status !== 'active' || admin.platformRole !== 'admin') {
      throw deny(
        403,
        'B2B_PLATFORM_ADMIN_REQUIRED',
        'Only an active platform admin may perform this action.',
      );
    }
  }

  private async activeTerms(tx: Pick<Database, 'query'>, version: string) {
    const terms = await tx.query.b2bTermsVersions.findFirst({
      where: and(eq(b2bTermsVersions.version, version), eq(b2bTermsVersions.state, 'active')),
    });
    if (!terms || !terms.effectiveAt || terms.effectiveAt > new Date()) {
      throw deny(409, 'B2B_TERMS_NOT_ACTIVE', 'No owner-approved B2B terms version is active.');
    }
    const document = await tx.query.b2bTermsDocuments.findFirst({
      where: eq(b2bTermsDocuments.termsVersionId, terms.id),
    });
    if (!document || (await digestTerms(document.termsText)) !== terms.termsDigest) {
      throw deny(409, 'B2B_TERMS_CONTENT_INVALID', 'The active B2B terms document is unavailable.');
    }
    return { ...terms, termsText: document.termsText };
  }

  async getCurrentTerms() {
    const terms = await this.db.query.b2bTermsVersions.findFirst({
      where: eq(b2bTermsVersions.state, 'active'),
    });
    if (!terms || !terms.effectiveAt || terms.effectiveAt > new Date()) {
      throw deny(404, 'B2B_TERMS_NOT_ACTIVE', 'No B2B participation terms are currently active.');
    }
    return this.activeTerms(this.db, terms.version);
  }

  async listTerms(platformAdminId: string) {
    await this.requireActivePlatformAdmin(this.db, platformAdminId);
    const versions = await this.db
      .select({
        id: b2bTermsVersions.id,
        version: b2bTermsVersions.version,
        termsDigest: b2bTermsVersions.termsDigest,
        state: b2bTermsVersions.state,
        effectiveAt: b2bTermsVersions.effectiveAt,
        retiredAt: b2bTermsVersions.retiredAt,
        createdAt: b2bTermsVersions.createdAt,
        authoredByUserId: b2bTermsDocuments.authoredByUserId,
        termsText: b2bTermsDocuments.termsText,
      })
      .from(b2bTermsVersions)
      .leftJoin(b2bTermsDocuments, eq(b2bTermsDocuments.termsVersionId, b2bTermsVersions.id))
      .orderBy(b2bTermsVersions.createdAt, b2bTermsVersions.version);
    const events = await this.db
      .select()
      .from(b2bTermsLifecycleEvents)
      .orderBy(b2bTermsLifecycleEvents.createdAt, b2bTermsLifecycleEvents.id);
    const byVersion = new Map<string, typeof events>();
    for (const event of events) {
      const current = byVersion.get(event.termsVersionId) ?? [];
      current.push(event);
      byVersion.set(event.termsVersionId, current);
    }
    return versions.map((version) => ({ ...version, events: byVersion.get(version.id) ?? [] }));
  }

  async createDraft(input: { platformAdminId: string; version: string; termsText: string }) {
    await this.requireActivePlatformAdmin(this.db, input.platformAdminId);
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(input.version)) {
      throw deny(422, 'B2B_TERMS_VERSION_INVALID', 'The terms version identifier is invalid.');
    }
    if (input.termsText.trim().length < 1 || input.termsText.length > 100_000) {
      throw deny(422, 'B2B_TERMS_TEXT_INVALID', 'Terms text must contain 1 to 100000 characters.');
    }
    const termsDigest = await digestTerms(input.termsText);
    return this.db.transaction(async (tx) => {
      const [terms] = await tx
        .insert(b2bTermsVersions)
        .values({ version: input.version, termsDigest, state: 'draft' })
        .returning();
      if (!terms) throw deny(409, 'B2B_TERMS_DRAFT_FAILED', 'Terms draft could not be created.');
      await tx.insert(b2bTermsDocuments).values({
        termsVersionId: terms.id,
        termsText: input.termsText,
        authoredByUserId: input.platformAdminId,
      });
      await tx.insert(b2bTermsLifecycleEvents).values({
        termsVersionId: terms.id,
        actorUserId: input.platformAdminId,
        eventType: 'draft_created',
      });
      await tx.insert(auditLog).values({
        businessId: null,
        actorUserId: input.platformAdminId,
        action: 'b2b.terms_draft_created',
        entityType: 'b2b_terms_version',
        entityId: terms.id,
        metadata: { version: terms.version, termsDigest },
      });
      return { ...terms, termsText: input.termsText };
    });
  }

  async submitForReview(input: { platformAdminId: string; version: string }) {
    await this.requireActivePlatformAdmin(this.db, input.platformAdminId);
    return this.db.transaction(async (tx) => {
      const [terms] = await tx
        .select()
        .from(b2bTermsVersions)
        .where(eq(b2bTermsVersions.version, input.version))
        .for('update')
        .limit(1);
      if (!terms) throw deny(404, 'B2B_TERMS_VERSION_NOT_FOUND', 'Terms version not found.');
      const document = await tx.query.b2bTermsDocuments.findFirst({
        where: eq(b2bTermsDocuments.termsVersionId, terms.id),
      });
      const events = await tx.query.b2bTermsLifecycleEvents.findMany({
        where: eq(b2bTermsLifecycleEvents.termsVersionId, terms.id),
      });
      if (
        terms.state !== 'draft' ||
        !document ||
        (await digestTerms(document.termsText)) !== terms.termsDigest ||
        events.some((event) => event.eventType === 'submitted' || event.eventType === 'approved' || event.eventType === 'rejected')
      ) {
        throw deny(409, 'B2B_TERMS_STATE_CONFLICT', 'This terms version cannot be submitted.');
      }
      await tx.insert(b2bTermsLifecycleEvents).values({
        termsVersionId: terms.id,
        actorUserId: input.platformAdminId,
        eventType: 'submitted',
      });
      await tx.insert(auditLog).values({
        businessId: null,
        actorUserId: input.platformAdminId,
        action: 'b2b.terms_submitted_for_review',
        entityType: 'b2b_terms_version',
        entityId: terms.id,
        metadata: { version: terms.version, termsDigest: terms.termsDigest },
      });
      return { id: terms.id, version: terms.version, state: 'submitted' as const };
    });
  }

  async reviewTerms(input: {
    platformAdminId: string;
    version: string;
    decision: 'approved' | 'rejected';
    reason: string;
  }) {
    await this.requireActivePlatformAdmin(this.db, input.platformAdminId);
    const reason = input.reason.trim();
    if (reason.length < 1 || reason.length > REASON_MAX) {
      throw deny(422, 'B2B_REASON_INVALID', `A reason of 1 to ${REASON_MAX} characters is required.`);
    }
    return this.db.transaction(async (tx) => {
      const [terms] = await tx
        .select()
        .from(b2bTermsVersions)
        .where(eq(b2bTermsVersions.version, input.version))
        .for('update')
        .limit(1);
      if (!terms) throw deny(404, 'B2B_TERMS_VERSION_NOT_FOUND', 'Terms version not found.');
      const document = await tx.query.b2bTermsDocuments.findFirst({
        where: eq(b2bTermsDocuments.termsVersionId, terms.id),
      });
      const events = await tx.query.b2bTermsLifecycleEvents.findMany({
        where: eq(b2bTermsLifecycleEvents.termsVersionId, terms.id),
      });
      if (
        terms.state !== 'draft' ||
        !document ||
        (await digestTerms(document.termsText)) !== terms.termsDigest ||
        !events.some((event) => event.eventType === 'submitted') ||
        events.some((event) => event.eventType === 'approved' || event.eventType === 'rejected')
      ) {
        throw deny(409, 'B2B_TERMS_STATE_CONFLICT', 'This terms version is not awaiting review.');
      }
      if (document.authoredByUserId === input.platformAdminId) {
        throw deny(403, 'B2B_TERMS_INDEPENDENT_REVIEW_REQUIRED', 'A different platform admin must review the draft.');
      }
      await tx.insert(b2bTermsLifecycleEvents).values({
        termsVersionId: terms.id,
        actorUserId: input.platformAdminId,
        eventType: input.decision,
        reason,
      });
      await tx.insert(auditLog).values({
        businessId: null,
        actorUserId: input.platformAdminId,
        action: `b2b.terms_${input.decision}`,
        entityType: 'b2b_terms_version',
        entityId: terms.id,
        metadata: { version: terms.version, termsDigest: terms.termsDigest, reason },
      });
      return { id: terms.id, version: terms.version, decision: input.decision };
    });
  }

  /**
   * B2B-ACTIVATION-01: makes an independently approved draft the one active terms version. The caller must restate the exact
   * SHA-256 digest of the text being activated and, when another version is active, the version it supersedes, so nothing is
   * activated or retired by accident. Approval alone never activates terms; this step is separate and audited.
   */
  async activateTerms(input: {
    platformAdminId: string;
    version: string;
    confirmDigest: string;
    supersedesVersion?: string | null;
    reason: string;
  }) {
    await this.requireActivePlatformAdmin(this.db, input.platformAdminId);
    const reason = input.reason.trim();
    if (reason.length < 1 || reason.length > REASON_MAX) {
      throw deny(422, 'B2B_REASON_INVALID', `A reason of 1 to ${REASON_MAX} characters is required.`);
    }
    return this.db.transaction(async (tx) => {
      const [terms] = await tx
        .select()
        .from(b2bTermsVersions)
        .where(eq(b2bTermsVersions.version, input.version))
        .for('update')
        .limit(1);
      if (!terms) throw deny(404, 'B2B_TERMS_VERSION_NOT_FOUND', 'Terms version not found.');
      const document = await tx.query.b2bTermsDocuments.findFirst({
        where: eq(b2bTermsDocuments.termsVersionId, terms.id),
      });
      const events = await tx.query.b2bTermsLifecycleEvents.findMany({
        where: eq(b2bTermsLifecycleEvents.termsVersionId, terms.id),
      });
      const approved = events.some((event) => event.eventType === 'approved');
      const rejected = events.some((event) => event.eventType === 'rejected');
      if (terms.state !== 'draft' || !document || !approved || rejected) {
        throw deny(409, 'B2B_TERMS_NOT_APPROVED', 'Only an independently approved draft can be activated.');
      }
      if ((await digestTerms(document.termsText)) !== terms.termsDigest || input.confirmDigest !== terms.termsDigest) {
        throw deny(409, 'B2B_TERMS_DIGEST_MISMATCH', 'The confirmed digest does not match the approved terms text.');
      }
      if (hasUnresolvedPlaceholders(document.termsText)) {
        throw deny(409, 'B2B_TERMS_UNRESOLVED_PLACEHOLDERS', 'These terms still contain an unresolved policy-version pin or engineering note and cannot be activated.');
      }
      const [current] = await tx
        .select()
        .from(b2bTermsVersions)
        .where(eq(b2bTermsVersions.state, 'active'))
        .for('update')
        .limit(1);
      if ((current?.version ?? null) !== (input.supersedesVersion ?? null)) {
        throw deny(409, 'B2B_TERMS_SUPERSEDE_MISMATCH', 'Confirm the currently active version that this activation retires.');
      }
      if (current) {
        await tx
          .update(b2bTermsVersions)
          .set({ state: 'retired', retiredAt: sql`now()` })
          .where(and(eq(b2bTermsVersions.id, current.id), eq(b2bTermsVersions.state, 'active')));
        await tx.insert(auditLog).values({
          businessId: null,
          actorUserId: input.platformAdminId,
          action: 'b2b.terms_retired',
          entityType: 'b2b_terms_version',
          entityId: current.id,
          metadata: { version: current.version, termsDigest: current.termsDigest, supersededBy: terms.version, reason },
        });
      }
      const [activated] = await tx
        .update(b2bTermsVersions)
        .set({ state: 'active', effectiveAt: sql`now()` })
        .where(and(eq(b2bTermsVersions.id, terms.id), eq(b2bTermsVersions.state, 'draft')))
        .returning({ effectiveAt: b2bTermsVersions.effectiveAt });
      if (!activated) throw deny(409, 'B2B_TERMS_STATE_CONFLICT', 'This terms version changed during activation.');
      await tx.insert(auditLog).values({
        businessId: null,
        actorUserId: input.platformAdminId,
        action: 'b2b.terms_activated',
        entityType: 'b2b_terms_version',
        entityId: terms.id,
        metadata: { version: terms.version, termsDigest: terms.termsDigest, supersedes: current?.version ?? null, reason },
      });
      return {
        id: terms.id,
        version: terms.version,
        termsDigest: terms.termsDigest,
        state: 'active' as const,
        effectiveAt: activated.effectiveAt,
        retiredVersion: current?.version ?? null,
      };
    });
  }

  /**
   * B2B-ACTIVATION-01 (01D/01I): fresh, unconsumed acceptances of the active terms that are waiting for platform enrollment, with
   * each business's current verification state, so a platform admin can enroll within the receipt's validity window. Read-only.
   */
  async listPendingEnrollments(platformAdminId: string) {
    await this.requireActivePlatformAdmin(this.db, platformAdminId);
    const rows = await this.db
      .select({
        acceptanceRef: b2bTermsAcceptanceReceipts.id,
        businessId: b2bTermsAcceptanceReceipts.businessId,
        businessName: businesses.name,
        consentingUserId: b2bTermsAcceptanceReceipts.actorUserId,
        termsVersion: b2bTermsVersions.version,
        acceptedAt: b2bTermsAcceptanceReceipts.acceptedAt,
        expiresAt: b2bTermsAcceptanceReceipts.expiresAt,
      })
      .from(b2bTermsAcceptanceReceipts)
      .innerJoin(b2bTermsVersions, and(eq(b2bTermsVersions.id, b2bTermsAcceptanceReceipts.termsVersionId), eq(b2bTermsVersions.state, 'active')))
      .innerJoin(businesses, and(eq(businesses.id, b2bTermsAcceptanceReceipts.businessId), eq(businesses.status, 'active'), isNull(businesses.deletedAt)))
      .where(and(isNull(b2bTermsAcceptanceReceipts.consumedAt), gt(b2bTermsAcceptanceReceipts.expiresAt, sql`now()`)))
      .orderBy(desc(b2bTermsAcceptanceReceipts.acceptedAt))
      .limit(100);
    if (!rows.length) return [];
    const enrolled = await this.db
      .select({ businessId: b2bParticipations.businessId })
      .from(b2bParticipations)
      .where(inArray(b2bParticipations.businessId, [...new Set(rows.map((row) => row.businessId))]));
    const skip = new Set(enrolled.map((row) => row.businessId));
    const latest = new Map<string, (typeof rows)[number]>();
    for (const row of rows) if (!skip.has(row.businessId) && !latest.has(row.businessId)) latest.set(row.businessId, row);
    return Promise.all([...latest.values()].map(async (row) => ({
      ...row,
      verification: (await readVerificationStatus(this.db, row.businessId)).state,
    })));
  }

  /** Business-side acceptance. Writes an audit receipt bound to the terms version and digest. */
  async recordAcceptance(input: {
    businessId: string;
    authenticatedUserId: string;
    termsVersion: string;
  }) {
    return this.db.transaction(async (tx) => {
      const actor = await tx.query.users.findFirst({
        where: eq(users.id, input.authenticatedUserId),
      });
      if (!actor || actor.status !== 'active')
        throw deny(403, 'B2B_ACCEPTANCE_ACTIVE_USER_REQUIRED', 'An active user is required.');
      const [business] = await tx
        .select()
        .from(businesses)
        .where(eq(businesses.id, input.businessId))
        .for('update')
        .limit(1);
      if (!business || business.status !== 'active' || business.deletedAt) {
        throw deny(
          403,
          'B2B_ACCEPTANCE_ACTIVE_BUSINESS_REQUIRED',
          'An active business is required.',
        );
      }
      const authority = await tx
        .select({ id: userBusinessRoles.id })
        .from(userBusinessRoles)
        .innerJoin(roles, eq(roles.id, userBusinessRoles.roleId))
        .innerJoin(rolePermissions, eq(rolePermissions.roleId, roles.id))
        .innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
        .where(
          and(
            eq(userBusinessRoles.userId, input.authenticatedUserId),
            eq(userBusinessRoles.businessId, input.businessId),
            isNull(userBusinessRoles.branchId),
            isNull(userBusinessRoles.deletedAt),
            eq(roles.businessId, input.businessId),
            isNull(roles.deletedAt),
            eq(permissions.key, B2B_ACCEPTANCE_AUTHORITY_KEY),
          ),
        )
        .limit(1);
      if (!authority.length)
        throw deny(
          403,
          'B2B_ACCEPTANCE_BUSINESS_WIDE_AUTHORITY_REQUIRED',
          'Business-wide authority is required to accept B2B terms.',
        );
      const terms = await this.activeTerms(tx, input.termsVersion);
      const [existingParticipation] = await tx
        .select()
        .from(b2bParticipations)
        .where(eq(b2bParticipations.businessId, input.businessId))
        .for('update')
        .limit(1);
      if (existingParticipation?.termsVersionId === terms.id && existingParticipation.termsDigest === terms.termsDigest) {
        throw deny(409, 'B2B_TERMS_ALREADY_ACCEPTED', 'This business has already accepted the current terms.');
      }
      if (existingParticipation?.status === 'withdrawn') {
        throw deny(409, 'B2B_PARTICIPATION_WITHDRAWN', 'A withdrawn participation cannot be renewed.');
      }
      const [receipt] = await tx
        .insert(b2bTermsAcceptanceReceipts)
        .values({
          businessId: input.businessId,
          actorUserId: input.authenticatedUserId,
          termsVersionId: terms.id,
          termsDigest: terms.termsDigest,
          expiresAt: sql`now() + interval '24 hours'`,
        })
        .returning();
      if (!receipt) throw deny(409, 'B2B_ACCEPTANCE_RECEIPT_FAILED', 'Acceptance could not be recorded.');
      await tx.insert(auditLog).values({
        businessId: input.businessId,
        actorUserId: input.authenticatedUserId,
        action: B2B_ACCEPTANCE_ACTION,
        entityType: 'b2b_participation',
        entityId: receipt.id,
        metadata: { termsVersion: terms.version, termsDigest: terms.termsDigest },
      });
      if (existingParticipation) {
        const [renewed] = await tx
          .update(b2bParticipations)
          .set({
            termsVersionId: terms.id,
            termsDigest: terms.termsDigest,
            acceptanceReceiptId: receipt.id,
            acceptedByUserId: input.authenticatedUserId,
            acceptedAt: receipt.acceptedAt,
            updatedAt: receipt.acceptedAt,
          })
          .where(eq(b2bParticipations.id, existingParticipation.id))
          .returning({ id: b2bParticipations.id });
        if (!renewed) throw deny(409, 'B2B_TERMS_RENEWAL_FAILED', 'Terms acceptance could not be applied.');
        const [consumed] = await tx
          .update(b2bTermsAcceptanceReceipts)
          .set({ consumedAt: sql`now()`, consumedByUserId: input.authenticatedUserId })
          .where(
            and(
              eq(b2bTermsAcceptanceReceipts.id, receipt.id),
              isNull(b2bTermsAcceptanceReceipts.consumedAt),
              isNull(b2bTermsAcceptanceReceipts.consumedByUserId),
            ),
          )
          .returning({ id: b2bTermsAcceptanceReceipts.id });
        if (!consumed) throw deny(409, 'B2B_ACCEPTANCE_RECEIPT_REPLAYED', 'Acceptance was already used.');
        await tx.insert(b2bParticipationEvents).values({
          participationId: existingParticipation.id,
          businessId: input.businessId,
          eventType: 'terms_reaccepted',
          actorUserId: input.authenticatedUserId,
          metadata: { termsVersion: terms.version, termsDigest: terms.termsDigest, acceptanceRef: receipt.id },
        });
        await tx.insert(auditLog).values({
          businessId: input.businessId,
          actorUserId: input.authenticatedUserId,
          action: 'b2b.participation_terms_reaccepted',
          entityType: 'b2b_participation',
          entityId: existingParticipation.id,
          metadata: { termsVersion: terms.version, termsDigest: terms.termsDigest, acceptanceRef: receipt.id },
        });
      }
      return {
        acceptanceRef: receipt.id,
        termsVersion: terms.version,
        termsDigest: terms.termsDigest,
        acceptedAt: receipt.acceptedAt,
        expiresAt: receipt.expiresAt,
      };
    });
  }

  /** Platform enrollment. Requires a fresh acceptance receipt from a business-wide authority of THIS business. */
  async enroll(input: {
    businessId: string;
    consentingUserId: string;
    platformAdminId: string;
    termsVersion: string;
    acceptanceRef: string;
  }) {
    await this.requireBusinessVerification(input.businessId);
    return this.db.transaction(async (tx) => {
      await this.requireActivePlatformAdmin(tx, input.platformAdminId);
      const [business] = await tx
        .select()
        .from(businesses)
        .where(eq(businesses.id, input.businessId))
        .for('update')
        .limit(1);
      if (!business || business.status !== 'active' || business.deletedAt) {
        throw deny(409, 'B2B_ENROLLMENT_BUSINESS_INACTIVE', 'The business is not active.');
      }
      const terms = await this.activeTerms(tx, input.termsVersion);
      const [receipt] = await tx
        .select()
        .from(b2bTermsAcceptanceReceipts)
        .where(
          and(
            eq(b2bTermsAcceptanceReceipts.id, input.acceptanceRef),
            eq(b2bTermsAcceptanceReceipts.businessId, input.businessId),
            eq(b2bTermsAcceptanceReceipts.actorUserId, input.consentingUserId),
          ),
        )
        .for('update')
        .limit(1);
      if (
        !receipt ||
        receipt.consumedAt ||
        receipt.acceptedAt.getTime() > Date.now() ||
        receipt.expiresAt.getTime() <= Date.now() ||
        receipt.expiresAt.getTime() - receipt.acceptedAt.getTime() !== RECEIPT_MAX_AGE_MS ||
        receipt.termsVersionId !== terms.id ||
        receipt.termsDigest !== terms.termsDigest
      ) {
        throw deny(
          409,
          'B2B_ENROLLMENT_VALID_ACCEPTANCE_REQUIRED',
          'A valid, current acceptance receipt is required.',
        );
      }
      const [existing] = await tx
        .select()
        .from(b2bParticipations)
        .where(eq(b2bParticipations.businessId, input.businessId))
        .for('update')
        .limit(1);
      if (existing)
        throw deny(
          409,
          'B2B_PARTICIPATION_ALREADY_EXISTS',
          'The business already has a participation record.',
        );
      const [row] = await tx
        .insert(b2bParticipations)
        .values({
          businessId: input.businessId,
          status: 'active',
          termsVersionId: terms.id,
          termsDigest: terms.termsDigest,
          acceptanceReceiptId: receipt.id,
          acceptedByUserId: input.consentingUserId,
          acceptedAt: receipt.acceptedAt,
          enrolledByUserId: input.platformAdminId,
        })
        .returning();
      if (!row) throw deny(409, 'B2B_ENROLLMENT_INSERT_FAILED', 'Enrollment failed.');
      const [consumed] = await tx
        .update(b2bTermsAcceptanceReceipts)
        .set({ consumedAt: sql`now()`, consumedByUserId: input.platformAdminId })
        .where(
          and(
            eq(b2bTermsAcceptanceReceipts.id, receipt.id),
            isNull(b2bTermsAcceptanceReceipts.consumedAt),
            isNull(b2bTermsAcceptanceReceipts.consumedByUserId),
          ),
        )
        .returning({ id: b2bTermsAcceptanceReceipts.id });
      if (!consumed) throw deny(409, 'B2B_ACCEPTANCE_RECEIPT_REPLAYED', 'Acceptance was already used.');
      await tx.insert(auditLog).values({
        businessId: input.businessId,
        actorUserId: input.platformAdminId,
        action: 'b2b.participation_enrolled',
        entityType: 'b2b_participation',
        entityId: row.id,
        metadata: {
          acceptanceRef: input.acceptanceRef,
          consentingUserId: input.consentingUserId,
          termsVersion: terms.version,
        },
      });
      await tx.insert(b2bParticipationEvents).values({
        participationId: row.id,
        businessId: input.businessId,
        eventType: 'enrolled',
        actorUserId: input.platformAdminId,
        metadata: { termsVersion: terms.version, acceptanceRef: input.acceptanceRef },
      });
      return row;
    });
  }

  async suspend(input: { businessId: string; platformAdminId: string; reason: string }) {
    const reason = input.reason?.trim() ?? '';
    if (reason.length < 1 || reason.length > REASON_MAX)
      throw deny(
        422,
        'B2B_REASON_INVALID',
        `A reason of 1 to ${REASON_MAX} characters is required.`,
      );
    return this.transition(
      input.businessId,
      input.platformAdminId,
      'active',
      'suspended',
      'b2b.participation_suspended',
      { reason },
    );
  }

  async reinstate(input: { businessId: string; platformAdminId: string; reason: string }) {
    const reason = input.reason?.trim() ?? '';
    if (reason.length < 1 || reason.length > REASON_MAX)
      throw deny(
        422,
        'B2B_REASON_INVALID',
        `A reason of 1 to ${REASON_MAX} characters is required.`,
      );
    return this.transition(
      input.businessId,
      input.platformAdminId,
      'suspended',
      'active',
      'b2b.participation_reinstated',
      { reason },
    );
  }

  private async transition(
    businessId: string,
    adminId: string,
    from: 'active' | 'suspended',
    to: 'active' | 'suspended',
    action: string,
    metadata: Record<string, unknown>,
  ) {
    return this.db.transaction(async (tx) => {
      await this.requireActivePlatformAdmin(tx, adminId);
      const now = new Date();
      // Conditional update = optimistic state check: a concurrent or repeated call matches no row and is a clean conflict.
      const [row] = await tx
        .update(b2bParticipations)
        .set({
          status: to,
          updatedAt: now,
          suspendedAt: to === 'suspended' ? now : null,
          suspendedByUserId: to === 'suspended' ? adminId : null,
        })
        .where(
          and(eq(b2bParticipations.businessId, businessId), eq(b2bParticipations.status, from)),
        )
        .returning();
      if (!row) {
        const current = await tx.query.b2bParticipations.findFirst({
          where: eq(b2bParticipations.businessId, businessId),
        });
        if (!current)
          throw deny(404, 'B2B_PARTICIPATION_NOT_FOUND', 'No participation record exists.');
        throw deny(
          409,
          'B2B_PARTICIPATION_STATE_CONFLICT',
          `Participation is ${current.status}, expected ${from}.`,
        );
      }
      await tx.insert(auditLog).values({
        businessId,
        actorUserId: adminId,
        action,
        entityType: 'b2b_participation',
        entityId: row.id,
        metadata,
      });
      await tx.insert(b2bParticipationEvents).values({
        participationId: row.id,
        businessId,
        eventType: to === 'suspended' ? 'suspended' : 'reinstated',
        actorUserId: adminId,
        metadata,
      });
      await tx.insert(b2bModerationActions).values({
        targetBusinessId: businessId,
        actorUserId: adminId,
        actionType: to === 'suspended' ? 'restrict_participation' : 'restore_participation',
        reasonCode: to === 'suspended' ? 'ADMIN_RESTRICTION' : 'ADMIN_REINSTATEMENT',
        reason: String(
          metadata.reason ??
            (to === 'active' ? 'Participation reinstated after platform review.' : ''),
        ),
      });
      await tx.insert(b2bNotifications).values({
        recipientBusinessId: businessId,
        eventKey: `participation:${row.id}:${action}:${now.toISOString()}`,
        eventType: 'moderation_action',
        subject:
          to === 'suspended'
            ? 'Business Network participation restricted'
            : 'Business Network participation restored',
        body:
          to === 'suspended'
            ? 'A platform administrator restricted participation. Contact support for details.'
            : 'A platform administrator restored participation.',
        resourceType: 'moderation',
        resourceId: row.id,
      });
      return row;
    });
  }

  async withdraw(input: { businessId: string; actorUserId: string }) {
    return this.db.transaction(async (tx) => {
      const actor = await tx.query.users.findFirst({ where: eq(users.id, input.actorUserId) });
      if (!actor || actor.status !== 'active')
        throw deny(403, 'B2B_WITHDRAWAL_ACTIVE_USER_REQUIRED', 'An active user is required.');
      const authority = await tx
        .select({ id: userBusinessRoles.id })
        .from(userBusinessRoles)
        .innerJoin(roles, eq(roles.id, userBusinessRoles.roleId))
        .innerJoin(rolePermissions, eq(rolePermissions.roleId, roles.id))
        .innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
        .where(
          and(
            eq(userBusinessRoles.userId, input.actorUserId),
            eq(userBusinessRoles.businessId, input.businessId),
            isNull(userBusinessRoles.branchId),
            isNull(userBusinessRoles.deletedAt),
            eq(roles.businessId, input.businessId),
            isNull(roles.deletedAt),
            eq(permissions.key, 'b2b:manage'),
          ),
        )
        .limit(1);
      if (!authority.length)
        throw deny(
          403,
          'B2B_WITHDRAWAL_BUSINESS_AUTHORITY_REQUIRED',
          'Business-wide B2B management authority is required.',
        );
      const now = new Date();
      const [row] = await tx
        .update(b2bParticipations)
        .set({
          status: 'withdrawn',
          withdrawnAt: now,
          withdrawnByUserId: input.actorUserId,
          suspendedAt: null,
          suspendedByUserId: null,
          updatedAt: now,
        })
        .where(
          and(
            eq(b2bParticipations.businessId, input.businessId),
            or(eq(b2bParticipations.status, 'active'), eq(b2bParticipations.status, 'suspended')),
          ),
        )
        .returning();
      if (!row)
        throw deny(
          409,
          'B2B_PARTICIPATION_WITHDRAWAL_CONFLICT',
          'There is no current participation to withdraw.',
        );
      await tx.insert(auditLog).values({
        businessId: input.businessId,
        actorUserId: input.actorUserId,
        action: 'b2b.participation_withdrawn',
        entityType: 'b2b_participation',
        entityId: row.id,
        metadata: {},
      });
      await tx.insert(b2bParticipationEvents).values({
        participationId: row.id,
        businessId: input.businessId,
        eventType: 'withdrawn',
        actorUserId: input.actorUserId,
        metadata: {},
      });
      return row;
    });
  }

  async findForBusiness(businessId: string) {
    return this.db.query.b2bParticipations.findFirst({
      where: eq(b2bParticipations.businessId, businessId),
    });
  }

  /** Fail-closed eligibility term for later blocks: only an `active` record on an active business counts. */
  async isParticipating(businessId: string): Promise<boolean> {
    const row = await this.findForBusiness(businessId);
    if (!row || row.status !== 'active') return false;
    const business = await this.db.query.businesses.findFirst({
      where: eq(businesses.id, businessId),
    });
    return !!business && business.status === 'active' && !business.deletedAt;
  }
}
