import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { SurveyInsightsService } from '../../src/surveys/survey-insights.service';
import { responsesToCsv } from '../../src/surveys/survey-response-csv';

/**
 * SURVEYS-FINAL-01: business survey insights against a real PostgreSQL. Counts, satisfaction, response paging, per-question analytics,
 * the read-only points value, business isolation and the absence of any customer identity in what a reviewer sees.
 */
describe.skipIf(!process.env.DATABASE_URL)('Survey insights (integration)', () => {
  let client: Client;
  let service: SurveyInsightsService;
  let businessA: string;
  let businessB: string;
  let campaignA: string;
  let campaignB: string;
  let customers: string[] = [];

  beforeAll(async () => {
    client = new Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    const db = buildDb(client);
    service = new SurveyInsightsService(db);
    const repos = createRepositories(db);
    const suffix = crypto.randomUUID();

    const makeBusiness = async (name: string) => (await repos.businesses.create({ name, slug: `${name}-${suffix}`.toLowerCase().replace(/[^a-z0-9-]/g, '-') })).id;
    businessA = await makeBusiness('Insights A');
    businessB = await makeBusiness('Insights B');

    for (let i = 0; i < 4; i += 1) {
      customers.push((await repos.customers.create({ phone: `+1592${Math.floor(Math.random() * 9_000_000 + 1_000_000)}`, phoneVerifiedAt: new Date() })).id);
    }

    const build = async (businessId: string, name: string) => {
      const survey = await repos.surveys.createSurvey({ ownerType: 'business', businessId, name, status: 'published' });
      const { version, questions } = await repos.surveys.createVersionWithQuestions(
        { surveyId: survey.id, version: 1, status: 'published', title: `${name} v1`, publishedAt: new Date() },
        [
          { key: 'rating', label: 'How was it?', type: 'rating', required: true, position: 0, validation: { min: 1, max: 5 } },
          { key: 'pick', label: 'What did you order?', type: 'single_choice', required: false, position: 1, options: ['Coffee', 'Tea'] },
          { key: 'note', label: 'Anything else?', type: 'textarea', required: false, position: 2 },
        ] as never,
      );
      const campaign = await repos.surveys.createCampaign({
        surveyId: survey.id, surveyVersionId: version.id, businessId, name: `${name} campaign`, status: 'active',
        audienceClass: 'customer', repeatPolicy: 'once_per_campaign',
      });
      return { survey, version, questions, campaign };
    };

    const a = await build(businessA, 'Insights A survey');
    const b = await build(businessB, 'Insights B survey');
    campaignA = a.campaign.id;
    campaignB = b.campaign.id;
    const q = (built: typeof a, key: string) => (built.questions as Array<{ id: string; key: string }>).find((x) => x.key === key)!.id;

    // Business A: three completed responses (ratings 5, 3, 4), one that was started but never finished. Business B: one completed response.
    const participate = async (built: typeof a, businessId: string, customerId: string, status: string, source: string, minutesAgo: number, answers: Array<[string, string, unknown]>) => {
      const p = await client.query(
        `insert into survey_participations (survey_id, survey_version_id, campaign_id, participant_customer_id, business_id, status, idempotency_key, source, completed_at)
         values ($1,$2,$3,$4,$5,$6,$7,$8, case when $6 = 'completed' then now() - ($9 || ' minutes')::interval else null end) returning id`,
        [built.survey.id, built.version.id, built.campaign.id, customerId, businessId, status, `key-${crypto.randomUUID()}`, source, String(minutesAgo)],
      );
      for (const [key, type, value] of answers) {
        await client.query(
          `insert into survey_answers (participation_id, question_id, question_key, question_label, question_type, value) values ($1,$2,$3,$3,$4,$5::jsonb)`,
          [p.rows[0].id, q(built, key), key, type, JSON.stringify(value)],
        );
      }
    };
    await participate(a, businessA, customers[0]!, 'completed', 'business_qr', 30, [['rating', 'rating', 5], ['pick', 'single_choice', 'Coffee'], ['note', 'textarea', 'Lovely staff']]);
    await participate(a, businessA, customers[1]!, 'completed', 'link', 20, [['rating', 'rating', 3], ['pick', 'single_choice', 'Tea']]);
    await participate(a, businessA, customers[2]!, 'completed', 'business_qr', 10, [['rating', 'rating', 4], ['pick', 'single_choice', 'Coffee']]);
    await participate(a, businessA, customers[3]!, 'started', 'direct', 5, []);
    await participate(b, businessB, customers[0]!, 'completed', 'link', 1, [['rating', 'rating', 1]]);

    await client.query(
      `insert into community_point_rules (source_type, resource_type, resource_id, version, status, points, activated_at)
       values ('survey_completion','survey_campaign',$1,1,'active',7, now())`,
      [campaignA],
    );
  });

  afterAll(async () => {
    await client.end();
  });

  it('counts only the caller business and computes measurable rates and satisfaction', async () => {
    const overview = await service.overview(businessA);
    expect(overview.surveys).toMatchObject({ total: 1, published: 1 });
    expect(overview.campaigns).toEqual({ total: 1, active: 1 });
    expect(overview.responses).toEqual({ started: 4, completed: 3, completionRate: 75 });
    // Ratings 5, 3, 4 on a 1 to 5 scale: (1 + 0.5 + 0.75) / 3 = 75%.
    expect(overview.satisfaction).toBe(75);
    expect(overview.recent).toHaveLength(3);
    expect(overview.recent[0]).toMatchObject({ campaignId: campaignA, source: 'business_qr' });
    expect(JSON.stringify(overview)).not.toContain(customers[0]);
  });

  it('shows no statistics for a business with no surveys instead of inventing them', async () => {
    const empty = await service.overview('00000000-0000-4000-8000-000000000001');
    expect(empty.surveys.total).toBe(0);
    expect(empty.responses).toEqual({ started: 0, completed: 0, completionRate: null });
    expect(empty.satisfaction).toBeNull();
    expect(empty.recent).toEqual([]);
  });

  it('lists campaigns with response counts and the active points value, read only', async () => {
    const [a] = await service.listCampaigns(businessA);
    expect(a).toMatchObject({ id: campaignA, completed: 3, started: 4, pointsPerCompletion: 7 });
    const [b] = await service.listCampaigns(businessB);
    // Business B has no scoped rule: it never inherits A's 7 points. It resolves the platform-wide rule if the schema seeds one (CI does), else null.
    expect(b).toMatchObject({ id: campaignB, completed: 1 });
    expect(b!.pointsPerCompletion).not.toBe(7);
  });

  it('pages completed responses newest first without any customer identity', async () => {
    const first = await service.responses(businessA, campaignA, { limit: 2 });
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();
    expect(first.items[0]!.answers.map((x) => x.key)).toEqual(['rating', 'pick']);
    const second = await service.responses(businessA, campaignA, { limit: 2, cursor: first.nextCursor });
    expect(second.items).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
    const everything = JSON.stringify([first, second]);
    for (const id of customers) expect(everything).not.toContain(id);
    expect(everything).toContain('Lovely staff');
    // The unfinished participation never appears as a response.
    expect(first.items.length + second.items.length).toBe(3);
  });

  it('SURVEYS-EXPORT-01 exports every completed response of the caller campaign without any customer identity', async () => {
    const exported = await service.exportRows(businessA, campaignA);
    expect(exported.truncated).toBe(false);
    expect(exported.rows).toHaveLength(3);
    const { csv } = responsesToCsv(exported.rows, { ref: 'reference', completedAt: 'completed_at', source: 'source' });
    const lines = csv.trimEnd().split('\r\n');
    expect(lines[0]).toBe('"reference","completed_at","source","rating","pick","note"');
    expect(lines).toHaveLength(4);
    expect(csv).toContain('Lovely staff');
    // Newest first: the 10-minute-old rating of 4 comes before the 30-minute-old rating of 5.
    expect(lines[1]).toContain('"4"');
    expect(lines[3]).toContain('"5"');
    for (const id of customers) expect(csv).not.toContain(id);
    // The unfinished participation and the other business response are absent.
    expect(csv).not.toContain('"1"');
  });

  it('SURVEYS-EXPORT-01 never exports another business campaign', async () => {
    await expect(service.exportRows(businessA, campaignB)).rejects.toMatchObject({ status: 404 });
    await expect(service.exportRows(businessB, campaignA)).rejects.toMatchObject({ status: 404 });
  });

  it('rejects a malformed cursor and never reads another business campaign', async () => {
    await expect(service.responses(businessA, campaignA, { cursor: 'not-a-cursor' })).rejects.toMatchObject({ status: 400 });
    await expect(service.responses(businessA, campaignB, {})).rejects.toMatchObject({ status: 404 });
    await expect(service.analytics(businessA, campaignB)).rejects.toMatchObject({ status: 404 });
    await expect(service.surveyDetail(businessA, crypto.randomUUID())).rejects.toMatchObject({ status: 404 });
  });

  it('aggregates answers per question without exposing free text', async () => {
    const analytics = await service.analytics(businessA, campaignA);
    expect(analytics).toMatchObject({ started: 4, completed: 3, completionRate: 75, satisfaction: 75 });
    const rating = analytics.questions.find((x) => x.key === 'rating')!;
    expect(rating).toMatchObject({ answered: 3, average: 4 });
    const pick = analytics.questions.find((x) => x.key === 'pick')!;
    expect(pick.distribution).toEqual([{ option: 'Coffee', count: 2 }, { option: 'Tea', count: 1 }]);
    const note = analytics.questions.find((x) => x.key === 'note')!;
    expect(note.distribution).toEqual([]);
    expect(JSON.stringify(analytics)).not.toContain('Lovely staff');
    expect(analytics.sources).toEqual([{ source: 'business_qr', completed: 2 }, { source: 'link', completed: 1 }]);
    expect(analytics.daily.reduce((n, d) => n + d.completed, 0)).toBe(3);
  });

  it('returns a survey with its versions and ordered questions only to its own business', async () => {
    const [survey] = (await client.query(`select id from surveys where business_id = $1`, [businessA])).rows;
    const detail = await service.surveyDetail(businessA, survey.id);
    expect(detail.versions).toHaveLength(1);
    expect(detail.latest?.questions.map((x) => x.key)).toEqual(['rating', 'pick', 'note']);
    await expect(service.surveyDetail(businessB, survey.id)).rejects.toMatchObject({ status: 404 });
  });
});
