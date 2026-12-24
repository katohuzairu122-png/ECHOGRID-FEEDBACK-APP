import { Hono, type Context } from 'hono';
import {
  startSurveyParticipationSchema,
  submitSurveyParticipationSchema,
} from '@echo-grid-feedback/shared-types';
import type { Bindings } from '../config/env';
import { createDb, type Database } from '../db/client';
import { createRepositories } from '../repositories';
import { customerAuthenticate, type CustomerAuthVariables } from '../middleware/customer-authenticate';
import { rateLimitByCustomer } from '../middleware/rate-limit';
import { parseJsonBody } from '../lib/validate';
import { ok } from '../lib/response';
import { parseListPagination } from '../lib/list-pagination';
import { SurveyParticipationService } from './survey-participation.service';
import { CommunityPointAwardService } from '../community/community-point-award.service';

type Env = {
  Bindings: Bindings;
  Variables: CustomerAuthVariables;
};

export const surveyCustomerRoutes = new Hono<Env>();

surveyCustomerRoutes.use('*', customerAuthenticate, rateLimitByCustomer());

function serializeCampaignDetail(result: Awaited<ReturnType<SurveyParticipationService['getCampaign']>>) {
  return {
    campaign: {
      id: result.campaign.id,
      surveyId: result.campaign.surveyId,
      surveyVersionId: result.campaign.surveyVersionId,
      businessId: result.campaign.businessId,
      branchId: result.campaign.branchId,
      name: result.campaign.name,
      status: result.campaign.status,
      audienceClass: result.campaign.audienceClass,
      repeatPolicy: result.campaign.repeatPolicy,
      startsAt: result.campaign.startsAt?.toISOString() ?? null,
      endsAt: result.campaign.endsAt?.toISOString() ?? null,
      maxResponses: result.campaign.maxResponses,
      exposeInQrResolver: result.campaign.exposeInQrResolver,
    },
    version: {
      id: result.version.id,
      surveyId: result.version.surveyId,
      version: result.version.version,
      status: result.version.status,
      title: result.version.title,
      description: result.version.description,
      publishedAt: result.version.publishedAt?.toISOString() ?? null,
      questions: result.questions.map((question) => ({
        id: question.id,
        key: question.key,
        label: question.label,
        type: question.type,
        required: question.required,
        position: question.position,
        options: question.options ?? null,
        validation: question.validation ?? null,
      })),
    },
  };
}

function serializeParticipation(row: {
  id: string;
  surveyId: string;
  surveyVersionId: string;
  campaignId: string;
  participantCustomerId: string;
  businessId: string | null;
  branchId: string | null;
  status: 'started' | 'submitted' | 'completed' | 'invalidated';
  source: 'direct' | 'business_qr' | 'customer_qr' | 'link' | 'staff_assisted' | 'other';
  startedAt: Date;
  submittedAt: Date | null;
  completedAt: Date | null;
  invalidatedAt: Date | null;
}) {
  return {
    id: row.id,
    surveyId: row.surveyId,
    surveyVersionId: row.surveyVersionId,
    campaignId: row.campaignId,
    participantCustomerId: row.participantCustomerId,
    businessId: row.businessId,
    branchId: row.branchId,
    status: row.status,
    source: row.source,
    startedAt: row.startedAt.toISOString(),
    submittedAt: row.submittedAt?.toISOString() ?? null,
    completedAt: row.completedAt?.toISOString() ?? null,
    invalidatedAt: row.invalidatedAt?.toISOString() ?? null,
  };
}

async function withDb<T>(c: Context<Env>, fn: (db: Database) => Promise<T>): Promise<T> {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    return await fn(db);
  } finally {
    c.executionCtx.waitUntil(close());
  }
}

surveyCustomerRoutes.get('/campaigns/:campaignId', async (c) => {
  return withDb(c, async (db) => {
    const result = await new SurveyParticipationService(db).getCampaign(
      c.get('customerId'),
      c.req.param('campaignId'),
    );
    return ok(c, serializeCampaignDetail(result));
  });
});

surveyCustomerRoutes.post('/campaigns/:campaignId/start', async (c) => {
  const body = await parseJsonBody(c.req.raw, startSurveyParticipationSchema);
  return withDb(c, async (db) => {
    const result = await new SurveyParticipationService(db).start(
      c.get('customerId'),
      c.req.param('campaignId'),
      body,
    );
    return ok(
      c,
      { participation: serializeParticipation(result.participation), inserted: result.inserted },
      result.inserted ? 201 : 200,
    );
  });
});

surveyCustomerRoutes.post('/campaigns/:campaignId/submit', async (c) => {
  const body = await parseJsonBody(c.req.raw, submitSurveyParticipationSchema);
  return withDb(c, async (db) => {
    const participation = await new SurveyParticipationService(db).submit(
      c.get('customerId'),
      c.req.param('campaignId'),
      body,
    );
    // SURVEYS-FINAL-01: a valid completion asks the EXISTING Community Point award path (one ledger, idempotent per completion and rule)
    // for its reward. Best effort by design: no applicable rule, a membership still pending or any award failure must never fail or
    // undo the customer's submitted answers, and the award is independent of what the answers say.
    if (participation.status === 'completed') {
      try {
        await new CommunityPointAwardService(db, c.env).evaluateSurveyCompletion(participation.id);
      } catch (error) {
        console.warn(JSON.stringify({ event: 'survey_reward_not_issued', reason: error instanceof Error ? error.name : 'unknown' }));
      }
    }
    return ok(c, serializeParticipation(participation));
  });
});

surveyCustomerRoutes.get('/participations', async (c) => {
  const { limit = 100, offset = 0 } = parseListPagination(new URL(c.req.url).searchParams, 100);
  return withDb(c, async (db) => {
    const rows = await createRepositories(db).surveyParticipations.listForCustomer(
      c.get('customerId'),
      { limit, offset },
    );
    return ok(c, rows.map(serializeParticipation));
  });
});
