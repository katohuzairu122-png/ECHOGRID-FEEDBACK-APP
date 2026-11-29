import { and, eq, sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import {
  auditLog,
  b2bParticipations,
  b2bResearchConsentEvents,
  b2bResearchParticipations,
  businesses,
} from '../db/schema';
import { AppError } from '../lib/errors';

export const B2B_RESEARCH_INVITATION_CONSENT_VERSION = 'b2b-research-invitations-v1';

export class B2bResearchService {
  constructor(private readonly db: Database) {}

  async getPreference(businessId: string) {
    const row = await this.db.query.b2bResearchParticipations.findFirst({
      where: eq(b2bResearchParticipations.businessId, businessId),
    });
    return {
      businessId,
      status: row?.status ?? 'opted_out',
      consentVersion: row?.consentVersion ?? null,
      consentedAt: row?.consentedAt?.toISOString() ?? null,
      withdrawnAt: row?.withdrawnAt?.toISOString() ?? null,
    };
  }

  async setPreference(input: {
    businessId: string;
    actorUserId: string;
    optedIn: boolean;
    consentVersion?: string;
  }) {
    if (input.optedIn && input.consentVersion !== B2B_RESEARCH_INVITATION_CONSENT_VERSION) {
      throw new AppError(
        'The current research invitation consent must be accepted explicitly.',
        400,
        'B2B_RESEARCH_CONSENT_REQUIRED',
      );
    }

    return this.db.transaction(async (tx) => {
      // Serialize changes for a business even when its preference row does not yet exist.
      const [business] = await tx
        .select({ id: businesses.id, status: businesses.status, deletedAt: businesses.deletedAt })
        .from(businesses)
        .where(eq(businesses.id, input.businessId))
        .for('update');
      if (!business || business.status !== 'active' || business.deletedAt) {
        throw new AppError(
          'An active business is required.',
          403,
          'B2B_RESEARCH_BUSINESS_INACTIVE',
        );
      }

      if (input.optedIn) {
        const participation = await tx.query.b2bParticipations.findFirst({
          where: and(
            eq(b2bParticipations.businessId, input.businessId),
            eq(b2bParticipations.status, 'active'),
          ),
        });
        if (!participation) {
          throw new AppError(
            'Active B2B participation is required to opt in to research invitations.',
            409,
            'B2B_RESEARCH_PARTICIPATION_REQUIRED',
          );
        }
      }

      const now = sql`now()`;
      const existing = await tx.query.b2bResearchParticipations.findFirst({
        where: eq(b2bResearchParticipations.businessId, input.businessId),
      });
      const nextStatus = input.optedIn ? 'opted_in' : 'opted_out';
      if (!existing) {
        await tx.insert(b2bResearchParticipations).values({
          businessId: input.businessId,
          status: nextStatus,
          consentVersion: input.optedIn ? B2B_RESEARCH_INVITATION_CONSENT_VERSION : null,
          consentedByUserId: input.optedIn ? input.actorUserId : null,
          consentedAt: input.optedIn ? now : null,
          withdrawnByUserId: null,
          withdrawnAt: null,
        });
      } else {
        await tx
          .update(b2bResearchParticipations)
          .set({
            status: nextStatus,
            consentVersion: input.optedIn ? B2B_RESEARCH_INVITATION_CONSENT_VERSION : null,
            consentedByUserId: input.optedIn ? input.actorUserId : null,
            consentedAt: input.optedIn ? now : null,
            withdrawnByUserId: input.optedIn ? null : input.actorUserId,
            withdrawnAt: input.optedIn ? null : now,
            updatedAt: now,
          })
          .where(eq(b2bResearchParticipations.businessId, input.businessId));
      }

      await tx.insert(b2bResearchConsentEvents).values({
        businessId: input.businessId,
        actorUserId: input.actorUserId,
        eventType: input.optedIn ? 'opted_in' : 'withdrawn',
        consentVersion: input.optedIn ? B2B_RESEARCH_INVITATION_CONSENT_VERSION : null,
        createdAt: now,
      });
      await tx.insert(auditLog).values({
        businessId: input.businessId,
        actorUserId: input.actorUserId,
        action: input.optedIn
          ? 'b2b.research_invitation_opted_in'
          : 'b2b.research_invitation_withdrawn',
        entityType: 'b2b_research_participation',
        entityId: input.businessId,
        metadata: {
          consentVersion: input.optedIn ? B2B_RESEARCH_INVITATION_CONSENT_VERSION : null,
          scope: 'invitation_preference_only',
        },
      });

      const row = await tx.query.b2bResearchParticipations.findFirst({
        where: eq(b2bResearchParticipations.businessId, input.businessId),
      });
      if (!row)
        throw new AppError(
          'Research preference could not be recorded.',
          500,
          'B2B_RESEARCH_WRITE_FAILED',
        );
      return {
        businessId: input.businessId,
        status: row.status,
        consentVersion: row.consentVersion,
        consentedAt: row.consentedAt?.toISOString() ?? null,
        withdrawnAt: row.withdrawnAt?.toISOString() ?? null,
      };
    });
  }
}
