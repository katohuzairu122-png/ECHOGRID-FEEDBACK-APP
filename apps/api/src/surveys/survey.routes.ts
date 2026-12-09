import { Hono, type Context } from 'hono';
import {
  createSurveyCampaignSchema,
  createSurveySchema,
  createSurveyVersionSchema,
} from '@echo-grid-feedback/shared-types';
import type { Bindings } from '../config/env';
import { createDb, type Database } from '../db/client';
import { createRepositories } from '../repositories';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { resolveTenantContext, type TenantVariables } from '../middleware/tenant-context';
import { requireBusinessWideAccess } from '../middleware/require-business-wide-access';
import { requirePermission } from '../middleware/require-permission';
import type { AuditVariables } from '../middleware/audit';
import { parseJsonBody } from '../lib/validate';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { SurveyManagementService } from './survey-management.service';
import { SurveyInsightsService, EXPORT_ROW_MAX } from './survey-insights.service';
import { responsesToCsv } from './survey-response-csv';

type Env = {
  Bindings: Bindings;
  Variables: AuthVariables & TenantVariables & AuditVariables;
};

export const surveyRoutes = new Hono<Env>();

surveyRoutes.use('*', authenticate, resolveTenantContext, requireBusinessWideAccess);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function uuidParam(value: string): string {
  if (!UUID_RE.test(value)) throw new AppError('Invalid identifier.', 400, 'VALIDATION_ERROR');
  return value;
}

async function withDb<T>(c: Context<Env>, fn: (db: Database) => Promise<T>): Promise<T> {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    return await fn(db);
  } finally {
    c.executionCtx.waitUntil(close());
  }
}

surveyRoutes.get('/', requirePermission('survey:view'), async (c) => {
  return withDb(c, async (db) => {
    const service = new SurveyManagementService(createRepositories(db));
    return ok(c, await service.listSurveys(c.get('businessId')));
  });
});

// SURVEYS-FINAL-01: read-only business insights. Registered before any `/:id` route so the static paths win.
surveyRoutes.get('/overview', requirePermission('survey:view'), async (c) => {
  return withDb(c, async (db) => ok(c, await new SurveyInsightsService(db).overview(c.get('businessId'))));
});

surveyRoutes.get('/campaigns/summary', requirePermission('survey:view'), async (c) => {
  return withDb(c, async (db) => ok(c, await new SurveyInsightsService(db).listCampaigns(c.get('businessId'))));
});

surveyRoutes.get('/campaigns/:id/analytics', requirePermission('survey:view'), async (c) => {
  return withDb(c, async (db) => ok(c, await new SurveyInsightsService(db).analytics(c.get('businessId'), uuidParam(c.req.param('id')))));
});

// Individual responses are a separate permission: aggregates never expose a single customer's answers.
surveyRoutes.get('/campaigns/:id/responses', requirePermission('survey:responses:view'), async (c) => {
  const limit = c.req.query('limit');
  const parsedLimit = limit === undefined ? undefined : Number(limit);
  if (parsedLimit !== undefined && (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 50)) {
    throw new AppError('limit must be an integer from 1 to 50.', 400, 'VALIDATION_ERROR');
  }
  return withDb(c, async (db) =>
    ok(c, await new SurveyInsightsService(db).responses(c.get('businessId'), uuidParam(c.req.param('id')), { limit: parsedLimit, cursor: c.req.query('cursor') ?? null })),
  );
});

/**
 * SURVEYS-EXPORT-01: CSV export of one campaign's completed responses. A POST on purpose: the audit middleware records only mutating
 * requests, and a bulk read of customer answers must leave an audit row. Same permission, same fields and same privacy as the
 * Responses list (no customer identity), capped at EXPORT_ROW_MAX rows. Returns the CSV text in the envelope; the web server turns it into a download.
 */
surveyRoutes.post('/campaigns/:id/responses/export', requirePermission('survey:responses:view'), async (c) => {
  const campaignId = uuidParam(c.req.param('id'));
  const exported = await withDb(c, (db) => new SurveyInsightsService(db).exportRows(c.get('businessId'), campaignId));
  const { csv, columns } = responsesToCsv(exported.rows, { ref: 'reference', completedAt: 'completed_at', source: 'source' });
  c.set('auditMetadata', {
    action: 'survey.responses_exported',
    entityType: 'survey_campaign',
    entityId: campaignId,
    details: { rowCount: exported.rows.length, truncated: exported.truncated, maxRows: EXPORT_ROW_MAX },
  });
  c.header('Cache-Control', 'private, no-store');
  return ok(c, { csv, rowCount: exported.rows.length, columns, truncated: exported.truncated, maxRows: EXPORT_ROW_MAX });
});

surveyRoutes.get('/:id', requirePermission('survey:view'), async (c) => {
  return withDb(c, async (db) => ok(c, await new SurveyInsightsService(db).surveyDetail(c.get('businessId'), uuidParam(c.req.param('id')))));
});

surveyRoutes.post('/', requirePermission('survey:manage'), async (c) => {
  const body = await parseJsonBody(c.req.raw, createSurveySchema);
  return withDb(c, async (db) => {
    const survey = await new SurveyManagementService(createRepositories(db)).createSurvey(
      c.get('businessId'),
      body,
      c.get('userId'),
    );
    c.set('auditMetadata', {
      action: 'survey.created',
      entityType: 'survey',
      entityId: survey.id,
    });
    return ok(c, survey, 201);
  });
});

surveyRoutes.post('/:id/versions', requirePermission('survey:manage'), async (c) => {
  const body = await parseJsonBody(c.req.raw, createSurveyVersionSchema);
  return withDb(c, async (db) => {
    const result = await new SurveyManagementService(createRepositories(db)).createVersion(
      c.get('businessId'),
      c.req.param('id'),
      body,
      c.get('userId'),
    );
    c.set('auditMetadata', {
      action: 'survey.version_created',
      entityType: 'survey_version',
      entityId: result.version.id,
    });
    return ok(c, result, 201);
  });
});

surveyRoutes.post(
  '/:id/versions/:versionId/publish',
  requirePermission('survey:manage'),
  async (c) => {
    return withDb(c, async (db) => {
      const version = await new SurveyManagementService(createRepositories(db)).publishVersion(
        c.get('businessId'),
        c.req.param('id'),
        c.req.param('versionId'),
        c.get('userId'),
      );
      c.set('auditMetadata', {
        action: 'survey.version_published',
        entityType: 'survey_version',
        entityId: version.id,
      });
      return ok(c, version);
    });
  },
);

surveyRoutes.post('/:id/pause', requirePermission('survey:manage'), async (c) => {
  return withDb(c, async (db) => {
    const survey = await new SurveyManagementService(createRepositories(db)).pauseSurvey(
      c.get('businessId'),
      c.req.param('id'),
      c.get('userId'),
    );
    c.set('auditMetadata', {
      action: 'survey.paused',
      entityType: 'survey',
      entityId: survey.id,
    });
    return ok(c, survey);
  });
});

surveyRoutes.post('/:id/close', requirePermission('survey:manage'), async (c) => {
  return withDb(c, async (db) => {
    const survey = await new SurveyManagementService(createRepositories(db)).closeSurvey(
      c.get('businessId'),
      c.req.param('id'),
      c.get('userId'),
    );
    c.set('auditMetadata', {
      action: 'survey.closed',
      entityType: 'survey',
      entityId: survey.id,
    });
    return ok(c, survey);
  });
});

surveyRoutes.get('/campaigns', requirePermission('survey:view'), async (c) => {
  return withDb(c, async (db) => {
    const service = new SurveyManagementService(createRepositories(db));
    return ok(c, await service.listCampaigns(c.get('businessId')));
  });
});

surveyRoutes.post('/campaigns', requirePermission('survey:manage'), async (c) => {
  const body = await parseJsonBody(c.req.raw, createSurveyCampaignSchema);
  return withDb(c, async (db) => {
    const campaign = await new SurveyManagementService(createRepositories(db)).createCampaign(
      c.get('businessId'),
      body,
      c.get('userId'),
    );
    c.set('auditMetadata', {
      action: 'survey.campaign_created',
      entityType: 'survey_campaign',
      entityId: campaign.id,
    });
    return ok(c, campaign, 201);
  });
});

surveyRoutes.post('/campaigns/:id/activate', requirePermission('survey:manage'), async (c) => {
  return withDb(c, async (db) => {
    const campaign = await new SurveyManagementService(createRepositories(db)).activateCampaign(
      c.get('businessId'),
      c.req.param('id'),
      c.get('userId'),
    );
    c.set('auditMetadata', {
      action: 'survey.campaign_activated',
      entityType: 'survey_campaign',
      entityId: campaign.id,
    });
    return ok(c, campaign);
  });
});

surveyRoutes.post('/campaigns/:id/pause', requirePermission('survey:manage'), async (c) => {
  return withDb(c, async (db) => {
    const campaign = await new SurveyManagementService(createRepositories(db)).pauseCampaign(
      c.get('businessId'),
      c.req.param('id'),
      c.get('userId'),
    );
    c.set('auditMetadata', {
      action: 'survey.campaign_paused',
      entityType: 'survey_campaign',
      entityId: campaign.id,
    });
    return ok(c, campaign);
  });
});

surveyRoutes.post('/campaigns/:id/close', requirePermission('survey:manage'), async (c) => {
  return withDb(c, async (db) => {
    const campaign = await new SurveyManagementService(createRepositories(db)).closeCampaign(
      c.get('businessId'),
      c.req.param('id'),
      c.get('userId'),
    );
    c.set('auditMetadata', {
      action: 'survey.campaign_closed',
      entityType: 'survey_campaign',
      entityId: campaign.id,
    });
    return ok(c, campaign);
  });
});
