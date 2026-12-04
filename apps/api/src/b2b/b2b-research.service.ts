import { and, desc, eq, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import {
  auditLog,
  b2bParticipations,
  b2bResearchConsentEvents,
  b2bResearchParticipations,
  b2bResearchRequestEvents,
  b2bResearchRequests,
  b2bResearchResponses,
  businesses,
  surveys,
  surveyQuestions,
  surveyVersions,
} from '../db/schema';
import { AppError } from '../lib/errors';
import { isUniqueViolation } from '../lib/pg-errors';
import { requireAuthoritativeB2bVerification } from './b2b-verification';
import {
  resolveB2bResearchDisclosurePolicy,
  type B2bResearchPolicyEnv,
} from './b2b-research-privacy';
import {
  buildB2bResearchReport,
  validateB2bResearchAnswers,
  type B2bResearchQuestion,
} from './b2b-research-survey';

export const B2B_RESEARCH_INVITATION_CONSENT_VERSION = 'b2b-research-invitations-v1';
export const B2B_RESEARCH_RESPONSE_CONSENT_VERSION = 'b2b-research-response-v1';

export class B2bResearchService {
  constructor(
    private readonly db: Database,
    private readonly requireBusinessVerification: (businessId: string) => Promise<void> = (businessId) => requireAuthoritativeB2bVerification(db, businessId),
  ) {}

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
    if (input.optedIn) await this.requireBusinessVerification(input.businessId);

    return this.db.transaction(async (tx) => {
      // Serialize changes for a business even when its preference row does not yet exist.
      const [business] = await tx
        .select({ id: businesses.id, status: businesses.status, deletedAt: businesses.deletedAt })
        .from(businesses)
        .where(eq(businesses.id, input.businessId))
        .for('update');
      if (!business || (input.optedIn && (business.status !== 'active' || business.deletedAt))) {
        throw new AppError(
          input.optedIn
            ? 'An active business is required to opt in.'
            : 'Business research preference was not found.',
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
      if (!input.optedIn) {
        // Erase confidential answer payloads on withdrawal while preserving a tombstone and audit trail.
        await tx
          .update(b2bResearchResponses)
          .set({ answers: null, withdrawnAt: now })
          .where(
            and(
              eq(b2bResearchResponses.businessId, input.businessId),
              isNull(b2bResearchResponses.withdrawnAt),
            ),
          );
      }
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

  async listAvailableRequests(input: { businessId: string }) {
    await this.requireBusinessVerification(input.businessId);
    const eligible = await this.db
      .select({ id: b2bResearchParticipations.businessId })
      .from(b2bResearchParticipations)
      .innerJoin(
        b2bParticipations,
        and(
          eq(b2bParticipations.businessId, b2bResearchParticipations.businessId),
          eq(b2bParticipations.status, 'active'),
        ),
      )
      .innerJoin(
        businesses,
        and(
          eq(businesses.id, b2bResearchParticipations.businessId),
          eq(businesses.status, 'active'),
          isNull(businesses.deletedAt),
        ),
      )
      .where(
        and(
          eq(b2bResearchParticipations.businessId, input.businessId),
          eq(b2bResearchParticipations.status, 'opted_in'),
        ),
      )
      .limit(1);
    if (!eligible.length) return [];
    const priorResponses = await this.db
      .select({ requestId: b2bResearchResponses.requestId, withdrawnAt: b2bResearchResponses.withdrawnAt })
      .from(b2bResearchResponses)
      .where(eq(b2bResearchResponses.businessId, input.businessId));
    const priorByRequest = new Map(priorResponses.map((response) => [response.requestId, response]));
    const priorRequestIds = [...priorByRequest.keys()];
    const requests = await this.db
      .select({
        id: b2bResearchRequests.id,
        title: b2bResearchRequests.title,
        surveyVersionId: b2bResearchRequests.surveyVersionId,
        openedAt: b2bResearchRequests.openedAt,
        status: b2bResearchRequests.status,
      })
      .from(b2bResearchRequests)
      .innerJoin(surveyVersions, eq(surveyVersions.id, b2bResearchRequests.surveyVersionId))
      .innerJoin(surveys, eq(surveys.id, surveyVersions.surveyId))
      .where(
        and(
          priorRequestIds.length
            ? or(
                eq(b2bResearchRequests.status, 'open'),
                inArray(b2bResearchRequests.id, priorRequestIds),
              )
            : eq(b2bResearchRequests.status, 'open'),
          eq(surveyVersions.status, 'published'),
          eq(surveys.ownerType, 'platform'),
        ),
      )
      .orderBy(desc(b2bResearchRequests.createdAt))
      .limit(50);
    if (!requests.length) return [];
    const result = [];
    for (const request of requests) {
      const prior = priorByRequest.get(request.id);
      const questions = request.status === 'open' && !prior
        ? await this.getEligibleQuestions(request.surveyVersionId)
        : [];
      result.push({
        id: request.id,
        title: request.title,
        status: request.status,
        responseStatus: !prior ? 'not_submitted' : prior.withdrawnAt ? 'withdrawn' : 'submitted',
        openedAt: request.openedAt?.toISOString() ?? null,
        questions,
      });
    }
    return result;
  }

  async submitResponse(input: {
    requestId: string;
    businessId: string;
    actorUserId: string;
    consentVersion: string;
    answers: Record<string, unknown>;
  }) {
    if (input.consentVersion !== B2B_RESEARCH_RESPONSE_CONSENT_VERSION) {
      throw new AppError(
        'Explicit consent to this research request is required.',
        400,
        'B2B_RESEARCH_RESPONSE_CONSENT_REQUIRED',
      );
    }
    await this.requireBusinessVerification(input.businessId);
    return this.db.transaction(async (tx) => {
      const [request] = await tx
        .select()
        .from(b2bResearchRequests)
        .where(eq(b2bResearchRequests.id, input.requestId))
        .for('update');
      if (!request || request.status !== 'open')
        throw new AppError(
          'Research request is unavailable.',
          404,
          'B2B_RESEARCH_REQUEST_NOT_FOUND',
        );
      const [eligible] = await tx
        .select({ businessId: businesses.id })
        .from(businesses)
        .innerJoin(
          b2bParticipations,
          and(
            eq(b2bParticipations.businessId, businesses.id),
            eq(b2bParticipations.status, 'active'),
          ),
        )
        .innerJoin(
          b2bResearchParticipations,
          and(
            eq(b2bResearchParticipations.businessId, businesses.id),
            eq(b2bResearchParticipations.status, 'opted_in'),
          ),
        )
        .where(
          and(
            eq(businesses.id, input.businessId),
            eq(businesses.status, 'active'),
            isNull(businesses.deletedAt),
          ),
        )
        .for('update');
      if (!eligible)
        throw new AppError(
          'Active B2B participation and current research opt-in are required.',
          403,
          'B2B_RESEARCH_PARTICIPATION_REQUIRED',
        );
      const [prior] = await tx
        .select({ id: b2bResearchResponses.id })
        .from(b2bResearchResponses)
        .where(
          and(
            eq(b2bResearchResponses.requestId, input.requestId),
            eq(b2bResearchResponses.businessId, input.businessId),
          ),
        )
        .limit(1);
      if (prior)
        throw new AppError(
          'This business has already responded to the request.',
          409,
          'B2B_RESEARCH_RESPONSE_EXISTS',
        );
      const questions = await this.getEligibleQuestions(request.surveyVersionId);
      const normalized = validateB2bResearchAnswers(questions, input.answers);
      await tx.insert(b2bResearchResponses).values({
        requestId: input.requestId,
        businessId: input.businessId,
        submittedByUserId: input.actorUserId,
        consentVersion: B2B_RESEARCH_RESPONSE_CONSENT_VERSION,
        answers: normalized,
      });
      await tx.insert(auditLog).values({
        businessId: input.businessId,
        actorUserId: input.actorUserId,
        action: 'b2b.research_response_submitted',
        entityType: 'b2b_research_request',
        entityId: input.requestId,
        metadata: {
          consentVersion: B2B_RESEARCH_RESPONSE_CONSENT_VERSION,
          answerCount: Object.keys(normalized).length,
        },
      });
      return { requestId: input.requestId, submitted: true };
    });
  }

  async withdrawResponse(input: { requestId: string; businessId: string; actorUserId: string }) {
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .select({ id: b2bResearchResponses.id })
        .from(b2bResearchResponses)
        .where(
          and(
            eq(b2bResearchResponses.requestId, input.requestId),
            eq(b2bResearchResponses.businessId, input.businessId),
            isNull(b2bResearchResponses.withdrawnAt),
          ),
        )
        .for('update');
      if (!row)
        throw new AppError('Research response not found.', 404, 'B2B_RESEARCH_RESPONSE_NOT_FOUND');
      await tx
        .update(b2bResearchResponses)
        .set({ answers: null, withdrawnAt: sql`now()` })
        .where(eq(b2bResearchResponses.id, row.id));
      await tx.insert(auditLog).values({
        businessId: input.businessId,
        actorUserId: input.actorUserId,
        action: 'b2b.research_response_withdrawn',
        entityType: 'b2b_research_request',
        entityId: input.requestId,
        metadata: { answerPayloadErased: true },
      });
      return { requestId: input.requestId, withdrawn: true };
    });
  }

  async createRequest(input: { surveyVersionId: string; title: string; actorUserId: string }) {
    const questions = await this.getEligibleQuestions(input.surveyVersionId);
    if (questions.length === 0)
      throw new AppError(
        'Research survey version is not eligible.',
        409,
        'B2B_RESEARCH_SURVEY_INELIGIBLE',
      );
    return this.db.transaction(async (tx) => {
      const [request] = await tx
        .insert(b2bResearchRequests)
        .values({
          surveyVersionId: input.surveyVersionId,
          title: input.title.trim(),
          invitationConsentVersion: B2B_RESEARCH_INVITATION_CONSENT_VERSION,
          createdByUserId: input.actorUserId,
        })
        .returning({ id: b2bResearchRequests.id });
      if (!request)
        throw new AppError(
          'Research request could not be created.',
          500,
          'B2B_RESEARCH_WRITE_FAILED',
        );
      await tx
        .insert(b2bResearchRequestEvents)
        .values({ requestId: request.id, actorUserId: input.actorUserId, eventType: 'created' });
      return { id: request.id, status: 'draft' as const };
    });
  }

  async transitionRequest(input: {
    requestId: string;
    actorUserId: string;
    action: 'open' | 'close';
  }) {
    return this.db.transaction(async (tx) => {
      const [request] = await tx
        .select()
        .from(b2bResearchRequests)
        .where(eq(b2bResearchRequests.id, input.requestId))
        .for('update');
      const expected = input.action === 'open' ? 'draft' : 'open';
      if (!request || request.status !== expected)
        throw new AppError(
          'Research request transition is not available.',
          409,
          'B2B_RESEARCH_REQUEST_STATE_INVALID',
        );
      const now = sql`now()`;
      await tx
        .update(b2bResearchRequests)
        .set(
          input.action === 'open'
            ? { status: 'open', openedAt: now, updatedAt: now }
            : { status: 'closed', closedAt: now, updatedAt: now },
        )
        .where(eq(b2bResearchRequests.id, input.requestId));
      await tx.insert(b2bResearchRequestEvents).values({
        requestId: input.requestId,
        actorUserId: input.actorUserId,
        eventType: input.action === 'open' ? 'opened' : 'closed',
      });
      return { id: input.requestId, status: input.action === 'open' ? 'open' : 'closed' };
    });
  }

  async releaseReport(input: {
    requestId: string;
    actorUserId: string;
    env: B2bResearchPolicyEnv;
  }) {
    // Platform-side release of an aggregate: eligibility was enforced per business when each response was submitted.
    return this.db
      .transaction(async (tx) => {
        const [request] = await tx
          .select()
          .from(b2bResearchRequests)
          .where(eq(b2bResearchRequests.id, input.requestId))
          .for('update');
        if (!request || request.status !== 'closed')
          throw new AppError(
            'Only closed research requests can be reported.',
            409,
            'B2B_RESEARCH_REQUEST_NOT_CLOSED',
          );
        if (request.reportJson) return request.reportJson;
        const policy = resolveB2bResearchDisclosurePolicy(input.env);
        if (!policy.enabled)
          throw new AppError(
            'Research publication is disabled or its privacy policy is incomplete.',
            503,
            'B2B_RESEARCH_PUBLICATION_DISABLED',
          );
        const [priorReport] = await tx
          .select({ id: b2bResearchRequests.id })
          .from(b2bResearchRequests)
          .where(
            and(
              eq(b2bResearchRequests.surveyVersionId, request.surveyVersionId),
              ne(b2bResearchRequests.id, request.id),
              isNotNull(b2bResearchRequests.reportJson),
            ),
          )
          .limit(1);
        if (priorReport)
          throw new AppError(
            'A report has already been released for this survey version.',
            409,
            'B2B_RESEARCH_OVERLAPPING_QUERY',
          );
        const questions = await this.getEligibleQuestions(request.surveyVersionId);
        const rows = await tx
          .select({
            answers: b2bResearchResponses.answers,
            businessId: b2bResearchResponses.businessId,
          })
          .from(b2bResearchResponses)
          .innerJoin(
            businesses,
            and(
              eq(businesses.id, b2bResearchResponses.businessId),
              eq(businesses.status, 'active'),
              isNull(businesses.deletedAt),
            ),
          )
          .innerJoin(
            b2bParticipations,
            and(
              eq(b2bParticipations.businessId, businesses.id),
              eq(b2bParticipations.status, 'active'),
            ),
          )
          .innerJoin(
            b2bResearchParticipations,
            and(
              eq(b2bResearchParticipations.businessId, businesses.id),
              eq(b2bResearchParticipations.status, 'opted_in'),
            ),
          )
          .where(
            and(
              eq(b2bResearchResponses.requestId, input.requestId),
              isNull(b2bResearchResponses.withdrawnAt),
            ),
          );
        const report = buildB2bResearchReport({
          businessCount: new Set(rows.map((row) => row.businessId)).size,
          responses: rows.map((row) => row.answers as Record<string, string | number | boolean>),
          questions,
          minGroupSize: policy.policy.minGroupSize,
          disclosurePolicyVersion: policy.policy.disclosurePolicyVersion,
        });
        await tx
          .update(b2bResearchRequests)
          .set({ reportJson: report, reportCreatedAt: sql`now()`, updatedAt: sql`now()` })
          .where(eq(b2bResearchRequests.id, input.requestId));
        await tx.insert(b2bResearchRequestEvents).values({
          requestId: input.requestId,
          actorUserId: input.actorUserId,
          eventType: 'report_released',
        });
        await tx.insert(auditLog).values({
          businessId: null,
          actorUserId: input.actorUserId,
          action: 'b2b.research_report_released',
          entityType: 'b2b_research_request',
          entityId: input.requestId,
          metadata: {
            disclosurePolicyVersion: policy.policy.disclosurePolicyVersion,
            reportShape: 'fixed_whole_request',
            minimumDistinctBusinesses: policy.policy.minGroupSize,
          },
        });
        return report;
      })
      .catch((error: unknown) => {
        if (!isUniqueViolation(error, ['b2b_research_requests_version_report_uq'])) {
          throw error;
        }
        throw new AppError(
          'A report has already been released for this survey version.',
          409,
          'B2B_RESEARCH_OVERLAPPING_QUERY',
        );
      });
  }

  private async getEligibleQuestions(versionId: string) {
    const [version] = await this.db
      .select({
        surveyId: surveyVersions.surveyId,
        status: surveyVersions.status,
        ownerType: surveys.ownerType,
      })
      .from(surveyVersions)
      .innerJoin(surveys, eq(surveys.id, surveyVersions.surveyId))
      .where(eq(surveyVersions.id, versionId))
      .limit(1);
    if (!version || version.status !== 'published' || version.ownerType !== 'platform')
      throw new AppError(
        'A published platform survey version is required.',
        409,
        'B2B_RESEARCH_SURVEY_INELIGIBLE',
      );
    const questions = await this.db
      .select({
        key: surveyQuestions.key,
        label: surveyQuestions.label,
        type: surveyQuestions.type,
        required: surveyQuestions.required,
        options: surveyQuestions.options,
      })
      .from(surveyQuestions)
      .where(eq(surveyQuestions.versionId, versionId));
    if (
      questions.length === 0 ||
      questions.length > 20 ||
      questions.some(
        (q) =>
          !['rating', 'single_choice', 'boolean'].includes(q.type) ||
          !q.key ||
          q.key.length > 64 ||
          !q.label.trim() ||
          q.label.length > 200 ||
          (q.type === 'single_choice' &&
            (!q.options?.length || q.options.some((o) => !o.trim() || o.length > 80))),
      )
    ) {
      throw new AppError(
        'Research surveys may use up to 20 fixed rating, choice, or boolean questions only.',
        409,
        'B2B_RESEARCH_SURVEY_INELIGIBLE',
      );
    }
    return questions as B2bResearchQuestion[];
  }
}
