import { and, eq, or } from 'drizzle-orm';
import type { Database } from '../db/client';
import {
  auditLog,
  b2bModerationActions,
  b2bAbuseReports,
  b2bPartnershipEvents,
  b2bPartnerships,
  b2bNotifications,
} from '../db/schema';
import { AppError } from '../lib/errors';

export type B2bPartnershipModerationAction = 'suspend' | 'reinstate' | 'terminate';

const conflict = (code: string, message: string) => new AppError(message, 409, code);
const reasonCode: Record<B2bPartnershipModerationAction, string> = {
  suspend: 'ADMIN_PARTNERSHIP_RESTRICTION',
  reinstate: 'ADMIN_PARTNERSHIP_REINSTATEMENT',
  terminate: 'ADMIN_PARTNERSHIP_TERMINATION',
};
const actionType: Record<B2bPartnershipModerationAction, string> = {
  suspend: 'suspend_partnership',
  reinstate: 'reinstate_partnership',
  terminate: 'terminate_partnership',
};

/** Platform-admin relationship moderation. Business consent fields are never written by this service. */
export class B2bModerationService {
  constructor(private readonly db: Database) {}

  async moderatePartnership(input: {
    partnershipId: string;
    platformAdminId: string;
    action: B2bPartnershipModerationAction;
    reason: string;
    relatedReportId?: string;
    now?: Date;
  }) {
    const reason = input.reason.trim();
    if (reason.length < 1 || reason.length > 1000) {
      throw new AppError('A moderation reason is required.', 400, 'B2B_MODERATION_REASON_REQUIRED');
    }
    const now = input.now ?? new Date();

    return this.db.transaction(async (tx) => {
      const [current] = await tx
        .select()
        .from(b2bPartnerships)
        .where(eq(b2bPartnerships.id, input.partnershipId))
        .for('update')
        .limit(1);
      if (!current) throw new AppError('Partnership not found.', 404, 'B2B_PARTNERSHIP_NOT_FOUND');
      if (input.relatedReportId) {
        const [report] = await tx
          .select({ targetBusinessId: b2bAbuseReports.targetBusinessId })
          .from(b2bAbuseReports)
          .where(eq(b2bAbuseReports.id, input.relatedReportId))
          .limit(1);
        if (
          !report ||
          ![current.businessAId, current.businessBId].includes(report.targetBusinessId)
        ) {
          throw new AppError('Related report not found.', 404, 'B2B_REPORT_NOT_FOUND');
        }
      }

      if (input.action === 'suspend' && current.status !== 'active') {
        throw conflict(
          'B2B_PARTNERSHIP_STATE_CONFLICT',
          'Only an active partnership can be restricted.',
        );
      }
      if (input.action === 'reinstate' && current.status !== 'suspended') {
        throw conflict(
          'B2B_PARTNERSHIP_STATE_CONFLICT',
          'Only a restricted partnership can be reinstated.',
        );
      }
      if (input.action === 'terminate' && current.status === 'terminated') {
        throw conflict('B2B_PARTNERSHIP_TERMINATED', 'The partnership has already ended.');
      }

      const nextStatus =
        input.action === 'suspend'
          ? 'suspended'
          : input.action === 'reinstate'
            ? 'active'
            : 'terminated';
      const [updated] = await tx
        .update(b2bPartnerships)
        .set({
          status: nextStatus,
          suspendedAt: input.action === 'suspend' ? now : null,
          suspendedByUserId: input.action === 'suspend' ? input.platformAdminId : null,
          suspensionReason: input.action === 'suspend' ? reason : null,
          terminatedAt: input.action === 'terminate' ? now : null,
          terminatedByBusinessId: null,
          terminatedByUserId: input.action === 'terminate' ? input.platformAdminId : null,
          terminatedByPlatformAdminId: input.action === 'terminate' ? input.platformAdminId : null,
          terminationReason: input.action === 'terminate' ? reason : null,
        })
        .where(
          and(
            eq(b2bPartnerships.id, current.id),
            or(eq(b2bPartnerships.status, 'active'), eq(b2bPartnerships.status, 'suspended')),
          ),
        )
        .returning();
      if (!updated) {
        throw conflict(
          'B2B_PARTNERSHIP_STATE_CONFLICT',
          'The partnership changed before moderation completed.',
        );
      }

      const [moderation] = await tx
        .insert(b2bModerationActions)
        .values({
          targetBusinessId: current.businessAId,
          partnershipId: current.id,
          actorUserId: input.platformAdminId,
          actionType: actionType[input.action],
          reasonCode: reasonCode[input.action],
          reason,
          relatedReportId: input.relatedReportId,
          createdAt: now,
        })
        .returning();
      if (!moderation) {
        throw new AppError(
          'The moderation action could not be recorded.',
          500,
          'B2B_MODERATION_AUDIT_FAILED',
        );
      }

      await tx.insert(b2bPartnershipEvents).values({
        partnershipId: current.id,
        eventType:
          input.action === 'terminate'
            ? 'terminated'
            : input.action === 'suspend'
              ? 'suspended'
              : 'reinstated',
        actorBusinessId: null,
        actorUserId: input.platformAdminId,
        actorRole: 'platform_admin',
        metadata: { reason, moderationActionId: moderation.id },
        createdAt: now,
      });

      await tx.insert(auditLog).values({
        businessId: null,
        actorUserId: input.platformAdminId,
        action: `b2b.partnership_${input.action === 'suspend' ? 'restricted' : input.action === 'reinstate' ? 'reinstated' : 'terminated'}`,
        entityType: 'b2b_partnership',
        entityId: current.id,
        metadata: {
          actorRole: 'admin',
          action: input.action,
          reason,
          moderationActionId: moderation.id,
          businessAId: current.businessAId,
          businessBId: current.businessBId,
          relatedReportId: input.relatedReportId ?? null,
        },
      });

      for (const businessId of [current.businessAId, current.businessBId]) {
        await tx.insert(b2bNotifications).values({
          recipientBusinessId: businessId,
          eventKey: `moderation:${moderation.id}:${businessId}`,
          eventType: 'moderation_action',
          subject:
            input.action === 'terminate'
              ? 'Partnership terminated'
              : input.action === 'suspend'
                ? 'Partnership access restricted'
                : 'Partnership access restored',
          body:
            input.action === 'terminate'
              ? 'Platform administration ended this business relationship.'
              : input.action === 'suspend'
                ? 'Platform administration temporarily restricted this business relationship.'
                : 'Platform administration restored this business relationship.',
          resourceType: 'moderation',
          resourceId: moderation.id,
          createdAt: now,
        });
      }

      return { partnership: updated, moderation };
    });
  }
}
