import { and, eq, isNull, or, sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import {
  auditLog,
  b2bParticipations,
  b2bPartnerMarketingConsentEvents,
  b2bPartnerMarketingPreferences,
  b2bPartnerships,
  businesses,
} from '../db/schema';
import { AppError } from '../lib/errors';
import { requireAuthoritativeB2bVerification } from './b2b-verification';

export const B2B_PARTNER_MARKETING_CONSENT_VERSION = 'b2b-partner-marketing-nonfinancial-v1';

export class B2bPartnerMarketingService {
  constructor(private readonly db: Database) {}

  private async partnershipForBusiness(
    tx: Parameters<Parameters<Database['transaction']>[0]>[0],
    partnershipId: string,
    businessId: string,
  ) {
    const [row] = await tx
      .select()
      .from(b2bPartnerships)
      .where(
        and(
          eq(b2bPartnerships.id, partnershipId),
          or(
            eq(b2bPartnerships.businessAId, businessId),
            eq(b2bPartnerships.businessBId, businessId),
          ),
        ),
      )
      .for('update')
      .limit(1);
    if (!row) {
      throw new AppError('Business network item not found.', 404, 'B2B_NOT_FOUND');
    }
    return row;
  }

  private async requireActivePartners(
    tx: Parameters<Parameters<Database['transaction']>[0]>[0],
    partnership: { businessAId: string; businessBId: string; status: string },
  ) {
    await requireAuthoritativeB2bVerification(tx, partnership.businessAId);
    await requireAuthoritativeB2bVerification(tx, partnership.businessBId);
    if (partnership.status !== 'active') {
      throw new AppError('An active partnership is required.', 409, 'B2B_PARTNERSHIP_INACTIVE');
    }
    const eligible = await tx
      .select({ id: b2bParticipations.id })
      .from(b2bParticipations)
      .innerJoin(businesses, eq(businesses.id, b2bParticipations.businessId))
      .where(
        and(
          or(
            eq(b2bParticipations.businessId, partnership.businessAId),
            eq(b2bParticipations.businessId, partnership.businessBId),
          ),
          eq(b2bParticipations.status, 'active'),
          eq(businesses.status, 'active'),
          isNull(businesses.deletedAt),
        ),
      );
    if (eligible.length !== 2) {
      throw new AppError('Active B2B participation is required.', 403, 'B2B_ACCESS_DENIED');
    }
  }

  async getPreference(partnershipId: string, businessId: string) {
    const partnership = await this.db.query.b2bPartnerships.findFirst({
      where: and(
        eq(b2bPartnerships.id, partnershipId),
        or(
          eq(b2bPartnerships.businessAId, businessId),
          eq(b2bPartnerships.businessBId, businessId),
        ),
      ),
    });
    if (!partnership) {
      throw new AppError('Business network item not found.', 404, 'B2B_NOT_FOUND');
    }
    const row = await this.db.query.b2bPartnerMarketingPreferences.findFirst({
      where: and(
        eq(b2bPartnerMarketingPreferences.partnershipId, partnershipId),
        eq(b2bPartnerMarketingPreferences.consentingBusinessId, businessId),
      ),
    });
    return {
      partnershipId,
      businessId,
      status: row?.status ?? 'opted_out',
      consentVersion: row?.consentVersion ?? null,
      consentedAt: row?.consentedAt?.toISOString() ?? null,
      withdrawnAt: row?.withdrawnAt?.toISOString() ?? null,
      campaignUse: 'disabled' as const,
    };
  }

  async setPreference(input: {
    partnershipId: string;
    businessId: string;
    actorUserId: string;
    optedIn: boolean;
    consentVersion?: string;
  }) {
    if (input.optedIn && input.consentVersion !== B2B_PARTNER_MARKETING_CONSENT_VERSION) {
      throw new AppError(
        'The current partner-marketing consent must be accepted explicitly.',
        400,
        'B2B_PARTNER_MARKETING_CONSENT_REQUIRED',
      );
    }

    return this.db.transaction(async (tx) => {
      const partnership = await this.partnershipForBusiness(
        tx,
        input.partnershipId,
        input.businessId,
      );
      if (input.optedIn) await this.requireActivePartners(tx, partnership);

      const existing = await tx.query.b2bPartnerMarketingPreferences.findFirst({
        where: and(
          eq(b2bPartnerMarketingPreferences.partnershipId, input.partnershipId),
          eq(b2bPartnerMarketingPreferences.consentingBusinessId, input.businessId),
        ),
      });
      const nextStatus = input.optedIn ? 'opted_in' : 'opted_out';
      const now = sql`now()`;
      if (!existing) {
        await tx.insert(b2bPartnerMarketingPreferences).values({
          partnershipId: partnership.id,
          consentingBusinessId: input.businessId,
          businessAId: partnership.businessAId,
          businessBId: partnership.businessBId,
          status: nextStatus,
          consentVersion: input.optedIn ? B2B_PARTNER_MARKETING_CONSENT_VERSION : null,
          consentedByUserId: input.optedIn ? input.actorUserId : null,
          consentedAt: input.optedIn ? now : null,
          withdrawnByUserId: input.optedIn ? null : input.actorUserId,
          withdrawnAt: input.optedIn ? null : now,
        });
      } else {
        await tx
          .update(b2bPartnerMarketingPreferences)
          .set({
            status: nextStatus,
            consentVersion: input.optedIn ? B2B_PARTNER_MARKETING_CONSENT_VERSION : null,
            consentedByUserId: input.optedIn ? input.actorUserId : null,
            consentedAt: input.optedIn ? now : null,
            withdrawnByUserId: input.optedIn ? null : input.actorUserId,
            withdrawnAt: input.optedIn ? null : now,
            updatedAt: now,
          })
          .where(
            and(
              eq(b2bPartnerMarketingPreferences.partnershipId, input.partnershipId),
              eq(b2bPartnerMarketingPreferences.consentingBusinessId, input.businessId),
            ),
          );
      }
      await tx.insert(b2bPartnerMarketingConsentEvents).values({
        partnershipId: input.partnershipId,
        consentingBusinessId: input.businessId,
        actorUserId: input.actorUserId,
        eventType: input.optedIn ? 'opted_in' : 'withdrawn',
        consentVersion: input.optedIn ? B2B_PARTNER_MARKETING_CONSENT_VERSION : null,
        createdAt: now,
      });
      await tx.insert(auditLog).values({
        businessId: input.businessId,
        actorUserId: input.actorUserId,
        action: input.optedIn
          ? 'b2b.partner_marketing_opted_in'
          : 'b2b.partner_marketing_withdrawn',
        entityType: 'b2b_partner_marketing_preference',
        entityId: input.partnershipId,
        metadata: {
          partnershipId: input.partnershipId,
          scope: 'nonfinancial_partner_marketing_proposals_only',
          campaignUse: 'disabled',
          consentVersion: input.optedIn ? B2B_PARTNER_MARKETING_CONSENT_VERSION : null,
        },
      });
      const row = await tx.query.b2bPartnerMarketingPreferences.findFirst({
        where: and(
          eq(b2bPartnerMarketingPreferences.partnershipId, input.partnershipId),
          eq(b2bPartnerMarketingPreferences.consentingBusinessId, input.businessId),
        ),
      });
      return {
        partnershipId: input.partnershipId,
        businessId: input.businessId,
        status: row?.status ?? 'opted_out',
        consentVersion: row?.consentVersion ?? null,
        consentedAt: row?.consentedAt?.toISOString() ?? null,
        withdrawnAt: row?.withdrawnAt?.toISOString() ?? null,
        campaignUse: 'disabled' as const,
      };
    });
  }
}
