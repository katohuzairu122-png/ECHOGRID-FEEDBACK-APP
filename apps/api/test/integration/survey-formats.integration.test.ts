import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { defaultFormatConfig, SURVEY_FORMAT_IDS, type SurveyFormatId } from '@echo-grid-feedback/shared-types';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { SurveyManagementService } from '../../src/surveys/survey-management.service';
import { SurveyInsightsService } from '../../src/surveys/survey-insights.service';
import { assertAnswerValue } from '../../src/surveys/survey-participation.service';
import { AppError } from '../../src/lib/errors';

/**
 * SURVEY-01: the format engine against a real PostgreSQL. Format surveys derive their engine questions on the server from a validated
 * configuration, the migration is backward compatible (legacy surveys keep working), tenant isolation holds, and the per-format
 * analytics are computed from stored answers only.
 */
describe.skipIf(!process.env.DATABASE_URL)('Survey formats (integration)', () => {
  let client: Client;
  let management: SurveyManagementService;
  let insights: SurveyInsightsService;
  let businessA: string;
  let businessB: string;
  const actor = '00000000-0000-4000-8000-0000000000aa';

  const configFor = (format: SurveyFormatId) => {
    const cfg = defaultFormatConfig(format);
    const q = cfg.questions[0] as unknown as { text: string; options?: Array<{ label: string }> };
    q.text = 'Question?';
    q.options?.forEach((o, i) => { o.label = `Option ${i + 1}`; });
    return cfg;
  };

  beforeAll(async () => {
    client = new Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    const db = buildDb(client);
    const repos = createRepositories(db);
    management = new SurveyManagementService(repos);
    insights = new SurveyInsightsService(db);
    const suffix = crypto.randomUUID();
    const make = async (name: string) => (await repos.businesses.create({ name, slug: `${name}-${suffix}`.toLowerCase().replace(/[^a-z0-9-]/g, '-') })).id;
    businessA = await make('Formats A');
    businessB = await make('Formats B');
  });

  afterAll(async () => {
    await client.end();
  });

  it('stores the format and the versioned configuration, and derives the engine questions on the server', async () => {
    for (const format of SURVEY_FORMAT_IDS) {
      const survey = await management.createSurvey(businessA, { name: `S ${format}`, format }, actor);
      expect(survey.format).toBe(format);
      const created = await management.createVersion(businessA, survey.id, { title: 'T', formatConfig: configFor(format) }, actor);
      expect(created.version.formatSchemaVersion).toBe(1);
      expect((created.version.formatConfig as { questions: unknown[] }).questions).toHaveLength(1);
      expect(created.questions).toHaveLength(1);
      expect(created.questions[0]!.key).toBe('q1');
    }
  });

  it('rejects an invalid configuration, free-form questions on a format survey, and a configuration on a legacy survey', async () => {
    const survey = await management.createSurvey(businessA, { name: 'Strict', format: 'ranking' }, actor);
    const bad = await management.createVersion(businessA, survey.id, { title: 'T', formatConfig: defaultFormatConfig('ranking') }, actor).catch((e: unknown) => e);
    expect(bad).toBeInstanceOf(AppError);
    expect((bad as AppError).code).toBe('SURVEY_FORMAT_CONFIG_INVALID');
    const freeForm = await management.createVersion(businessA, survey.id, { title: 'T', questions: [{ key: 'q1', label: 'L', type: 'text', required: false }] }, actor).catch((e: unknown) => e);
    expect((freeForm as AppError).code).toBe('SURVEY_FORMAT_CONFIG_REQUIRED');
    const legacy = await management.createSurvey(businessA, { name: 'Legacy' }, actor);
    expect(legacy.format).toBeNull();
    const smuggled = await management.createVersion(businessA, legacy.id, { title: 'T', formatConfig: configFor('yes_no') }, actor).catch((e: unknown) => e);
    expect((smuggled as AppError).code).toBe('SURVEY_FORMAT_NOT_SET');
    // Backward compatible: a legacy survey still takes free-form questions, with the format columns null.
    const ok = await management.createVersion(businessA, legacy.id, { title: 'T', questions: [{ key: 'q1', label: 'L', type: 'rating', required: true, validation: { min: 1, max: 5 } }] }, actor);
    expect(ok.version.formatConfig).toBeNull();
    expect(ok.questions[0]!.type).toBe('rating');
  });

  it('keeps businesses isolated', async () => {
    const survey = await management.createSurvey(businessA, { name: 'Private', format: 'yes_no' }, actor);
    const other = await management.createVersion(businessB, survey.id, { title: 'T', formatConfig: configFor('yes_no') }, actor).catch((e: unknown) => e);
    expect((other as AppError).status).toBe(404);
    await expect(insights.surveyDetail(businessB, survey.id)).rejects.toMatchObject({ status: 404 });
    const detail = await insights.surveyDetail(businessA, survey.id);
    expect(detail.format).toBe('yes_no');
  });

  it('validates answers against the stored engine questions for every format', async () => {
    const survey = await management.createSurvey(businessA, { name: 'Answers', format: 'ranking' }, actor);
    const { questions } = await management.createVersion(businessA, survey.id, { title: 'T', formatConfig: configFor('ranking') }, actor);
    const question = questions[0]!;
    expect(assertAnswerValue(question, ['Option 3', 'Option 1', 'Option 2'])).toEqual(['Option 3', 'Option 1', 'Option 2']);
    expect(() => assertAnswerValue(question, ['Option 1', 'Option 2'])).toThrowError(expect.objectContaining({ code: 'SURVEY_ANSWER_INVALID' }));
    expect(() => assertAnswerValue(question, 'Option 1')).toThrowError(expect.objectContaining({ code: 'SURVEY_ANSWER_INVALID' }));
  });

  it('summarises stored answers per format without any customer identity', async () => {
    const repos = createRepositories(buildDb(client));
    const survey = await management.createSurvey(businessA, { name: 'Analytics', format: 'ranking' }, actor);
    const { version, questions } = await management.createVersion(businessA, survey.id, { title: 'T', formatConfig: configFor('ranking') }, actor);
    const campaign = await repos.surveys.createCampaign({ surveyId: survey.id, surveyVersionId: version.id, businessId: businessA, name: 'C', status: 'active', audienceClass: 'customer', repeatPolicy: 'once_per_campaign' });
    const orders = [['Option 1', 'Option 2', 'Option 3'], ['Option 2', 'Option 1', 'Option 3'], ['Option 1', 'Option 3', 'Option 2']];
    for (const order of orders) {
      const customer = (await repos.customers.create({ phone: `+1593${Math.floor(Math.random() * 9_000_000 + 1_000_000)}`, phoneVerifiedAt: new Date() })).id;
      const p = await client.query(
        `insert into survey_participations (survey_id, survey_version_id, campaign_id, participant_customer_id, business_id, status, idempotency_key, source, completed_at)
         values ($1,$2,$3,$4,$5,'completed',$6,'link', now()) returning id`,
        [survey.id, version.id, campaign.id, customer, businessA, `k-${crypto.randomUUID()}`],
      );
      await client.query(
        `insert into survey_answers (participation_id, question_id, question_key, question_label, question_type, value) values ($1,$2,'q1','Question?','ranking',$3::jsonb)`,
        [p.rows[0].id, questions[0]!.id, JSON.stringify(order)],
      );
    }
    const analytics = await insights.analytics(businessA, campaign.id);
    expect(analytics.format).toBe('ranking');
    expect(analytics.summaryTruncated).toBe(false);
    const summary = analytics.questions[0]!.summary;
    expect(summary.kind).toBe('ranking');
    if (summary.kind === 'ranking') {
      expect(summary.answered).toBe(3);
      expect(summary.options[0]).toMatchObject({ option: 'Option 1', meanRank: 1.33, timesRanked: 3, rankCounts: [2, 1, 0] });
    }
    expect(JSON.stringify(analytics)).not.toMatch(/participant|customer/i);
    await expect(insights.analytics(businessB, campaign.id)).rejects.toMatchObject({ status: 404 });
  });
});
