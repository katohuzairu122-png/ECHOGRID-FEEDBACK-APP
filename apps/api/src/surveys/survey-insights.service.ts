import { sql } from 'drizzle-orm';
import { summarizeAnswers, type QuestionSummary } from '@echo-grid-feedback/shared-types';
import type { Database } from '../db/client';
import { AppError } from '../lib/errors';
import type { ExportAnswer, ExportRow } from './survey-response-csv';

/**
 * SURVEYS-FINAL-01: read-only business insights over the existing survey engine. Nothing here writes, and nothing here creates a
 * second ledger. Every query is scoped by the caller's business id; a campaign or survey of another business is a plain 404.
 *
 * Privacy: responses and analytics never carry a customer id, name, phone, email or any other identifier. A response is shown
 * under a short opaque reference only, and free-text answers are returned to the authorized reviewer but never aggregated.
 */
const RESPONSE_PAGE_MAX = 50;
/** Export cap: bounded memory and database work per request; the response says when it was truncated. */
export const EXPORT_ROW_MAX = 5000;
const EXPORT_PAGE = 500;
/** Answers read per analytics request (bounded memory and database work). Summaries say when they describe a recent subset. */
const ANALYTICS_ANSWER_MAX = 20_000;
const DEFAULT_RATING_MIN = 1;
const DEFAULT_RATING_MAX = 5;

type Row = Record<string, unknown>;
const num = (value: unknown): number => (value === null || value === undefined ? 0 : Number(value));
const iso = (value: unknown): string | null => (value ? new Date(value as string | Date).toISOString() : null);

export interface SurveyOverview {
  surveys: { total: number; published: number; draft: number; paused: number; closed: number };
  campaigns: { total: number; active: number };
  responses: { started: number; completed: number; completionRate: number | null };
  satisfaction: number | null;
  recent: Array<{ campaignId: string; campaignName: string; completedAt: string; source: string }>;
}

export interface CampaignSummary {
  id: string;
  surveyId: string;
  surveyVersionId: string;
  /** SURVEY-01 primary format of the campaign's survey (null for legacy surveys). */
  surveyFormat: string | null;
  name: string;
  status: string;
  audienceClass: string;
  repeatPolicy: string;
  startsAt: string | null;
  endsAt: string | null;
  maxResponses: number | null;
  exposeInQrResolver: boolean;
  branchId: string | null;
  completed: number;
  started: number;
  /** Community Points a valid completion earns today (platform-administered rule), or null when none applies. Read-only. */
  pointsPerCompletion: number | null;
}

export interface SurveyDetail {
  id: string;
  name: string;
  status: string;
  /** SURVEY-01 primary format; null for a survey created before the format engine. */
  format: string | null;
  versions: Array<{ id: string; version: number; status: string; title: string; publishedAt: string | null; questionCount: number }>;
  latest: null | {
    id: string;
    version: number;
    status: string;
    title: string;
    description: string | null;
    /** The versioned format configuration this version was built from, for the editor. Null for free-form versions. */
    formatConfig: Record<string, unknown> | null;
    questions: Array<{ id: string; key: string; label: string; type: string; required: boolean; options: string[] | null; validation: Record<string, unknown> | null }>;
  };
}

export interface ResponsePage {
  items: Array<{
    ref: string;
    completedAt: string;
    source: string;
    answers: Array<{ key: string; label: string; type: string; value: unknown }>;
  }>;
  nextCursor: string | null;
}

export interface CampaignAnalytics {
  started: number;
  completed: number;
  completionRate: number | null;
  satisfaction: number | null;
  daily: Array<{ date: string; completed: number }>;
  sources: Array<{ source: string; completed: number }>;
  questions: Array<{
    key: string;
    label: string;
    type: string;
    answered: number;
    average: number | null;
    distribution: Array<{ option: string; count: number }>;
    /** SURVEY-01 format-aware summary computed from the stored answers only (see summarizeAnswers). */
    summary: QuestionSummary;
  }>;
  /** True when more answers exist than were read for the summaries; the summaries then describe the most recent answers only. */
  summaryTruncated: boolean;
  format: string | null;
}

export class SurveyInsightsService {
  constructor(private readonly db: Database) {}

  async overview(businessId: string): Promise<SurveyOverview> {
    const [counts, satisfaction, recent] = await Promise.all([
      this.db.execute(sql`
        select
          (select count(*)::int from surveys where owner_type = 'business' and business_id = ${businessId}::uuid) as surveys_total,
          (select count(*)::int from surveys where owner_type = 'business' and business_id = ${businessId}::uuid and status = 'published') as surveys_published,
          (select count(*)::int from surveys where owner_type = 'business' and business_id = ${businessId}::uuid and status = 'draft') as surveys_draft,
          (select count(*)::int from surveys where owner_type = 'business' and business_id = ${businessId}::uuid and status = 'paused') as surveys_paused,
          (select count(*)::int from surveys where owner_type = 'business' and business_id = ${businessId}::uuid and status = 'closed') as surveys_closed,
          (select count(*)::int from survey_campaigns where business_id = ${businessId}::uuid) as campaigns_total,
          (select count(*)::int from survey_campaigns where business_id = ${businessId}::uuid and status = 'active') as campaigns_active,
          (select count(*)::int from survey_participations where business_id = ${businessId}::uuid) as started,
          (select count(*)::int from survey_participations where business_id = ${businessId}::uuid and status = 'completed') as completed`),
      this.satisfaction(sql`p.business_id = ${businessId}::uuid`),
      this.db.execute(sql`
        select p.campaign_id, c.name as campaign_name, p.completed_at, p.source
          from survey_participations p join survey_campaigns c on c.id = p.campaign_id
         where p.business_id = ${businessId}::uuid and p.status = 'completed' and p.completed_at is not null
         order by p.completed_at desc, p.id desc limit 8`),
    ]);
    const c = counts.rows[0] as Row;
    const started = num(c.started);
    const completed = num(c.completed);
    return {
      surveys: { total: num(c.surveys_total), published: num(c.surveys_published), draft: num(c.surveys_draft), paused: num(c.surveys_paused), closed: num(c.surveys_closed) },
      campaigns: { total: num(c.campaigns_total), active: num(c.campaigns_active) },
      responses: { started, completed, completionRate: started > 0 ? Math.round((completed / started) * 1000) / 10 : null },
      satisfaction,
      recent: (recent.rows as Row[]).map((r) => ({
        campaignId: String(r.campaign_id), campaignName: String(r.campaign_name), completedAt: iso(r.completed_at) as string, source: String(r.source),
      })),
    };
  }

  async listCampaigns(businessId: string): Promise<CampaignSummary[]> {
    const result = await this.db.execute(sql`
      select c.*, (select sv.format from surveys sv where sv.id = c.survey_id) as survey_format,
             (select count(*)::int from survey_participations p where p.campaign_id = c.id and p.status = 'completed') as completed,
             (select count(*)::int from survey_participations p where p.campaign_id = c.id) as started,
             coalesce(
               (select r.points from community_point_rules r where r.source_type = 'survey_completion' and r.status = 'active'
                   and r.resource_type = 'survey_campaign' and r.resource_id = c.id
                   and (r.starts_at is null or r.starts_at <= now()) and (r.ends_at is null or r.ends_at > now())
                 order by r.version desc limit 1),
               (select r.points from community_point_rules r where r.source_type = 'survey_completion' and r.status = 'active'
                   and r.resource_type is null and (r.starts_at is null or r.starts_at <= now()) and (r.ends_at is null or r.ends_at > now())
                 order by r.version desc limit 1)
             ) as points
        from survey_campaigns c
       where c.business_id = ${businessId}::uuid
       order by c.created_at desc, c.id desc
       limit 200`);
    return (result.rows as Row[]).map((r) => ({
      id: String(r.id), surveyId: String(r.survey_id), surveyVersionId: String(r.survey_version_id), surveyFormat: r.survey_format ? String(r.survey_format) : null, name: String(r.name), status: String(r.status),
      audienceClass: String(r.audience_class), repeatPolicy: String(r.repeat_policy), startsAt: iso(r.starts_at), endsAt: iso(r.ends_at),
      maxResponses: r.max_responses === null ? null : num(r.max_responses), exposeInQrResolver: r.expose_in_qr_resolver === true,
      branchId: r.branch_id ? String(r.branch_id) : null, completed: num(r.completed), started: num(r.started),
      pointsPerCompletion: r.points === null || r.points === undefined ? null : num(r.points),
    }));
  }

  async surveyDetail(businessId: string, surveyId: string): Promise<SurveyDetail> {
    const survey = await this.db.execute(sql`
      select id, name, status, format from surveys where id = ${surveyId}::uuid and owner_type = 'business' and business_id = ${businessId}::uuid`);
    const s = survey.rows[0] as Row | undefined;
    if (!s) throw new AppError('Survey not found.', 404, 'SURVEY_NOT_FOUND');
    const versions = await this.db.execute(sql`
      select v.id, v.version, v.status, v.title, v.description, v.published_at, v.format_config,
             (select count(*)::int from survey_questions q where q.version_id = v.id) as question_count
        from survey_versions v where v.survey_id = ${surveyId}::uuid order by v.version desc`);
    const rows = versions.rows as Row[];
    const latestRow = rows[0];
    let latest: SurveyDetail['latest'] = null;
    if (latestRow) {
      const questions = await this.db.execute(sql`
        select id, key, label, type, required, options, validation from survey_questions where version_id = ${String(latestRow.id)}::uuid order by position asc`);
      latest = {
        id: String(latestRow.id), version: num(latestRow.version), status: String(latestRow.status), title: String(latestRow.title),
        description: latestRow.description === null ? null : String(latestRow.description),
        formatConfig: (latestRow.format_config as Record<string, unknown> | null) ?? null,
        questions: (questions.rows as Row[]).map((q) => ({
          id: String(q.id), key: String(q.key), label: String(q.label), type: String(q.type), required: q.required === true,
          options: (q.options as string[] | null) ?? null, validation: (q.validation as Record<string, unknown> | null) ?? null,
        })),
      };
    }
    return {
      id: String(s.id), name: String(s.name), status: String(s.status), format: s.format ? String(s.format) : null,
      versions: rows.map((v) => ({ id: String(v.id), version: num(v.version), status: String(v.status), title: String(v.title), publishedAt: iso(v.published_at), questionCount: num(v.question_count) })),
      latest,
    };
  }

  /** Completed responses of one of the caller's campaigns, newest first, without any customer identity. */
  async responses(businessId: string, campaignId: string, input: { limit?: number | undefined; cursor?: string | null | undefined }): Promise<ResponsePage> {
    await this.assertCampaign(businessId, campaignId);
    const limit = Math.min(Math.max(Math.trunc(input.limit ?? 20), 1), RESPONSE_PAGE_MAX);
    const page = await this.fetchResponsePage(businessId, campaignId, limit, input.cursor);
    return { items: page.items.map((i) => ({ ...i, answers: i.answers.map(({ position: _position, ...rest }) => rest) })), nextCursor: page.nextCursor };
  }

  /**
   * SURVEYS-EXPORT-01: every completed response of one campaign as export rows, newest first, capped at EXPORT_ROW_MAX. Same scope,
   * same fields and same privacy as the Responses list; `truncated` is true when more rows exist than the cap. Read-only.
   */
  async exportRows(businessId: string, campaignId: string): Promise<{ rows: ExportRow[]; truncated: boolean }> {
    await this.assertCampaign(businessId, campaignId);
    const rows: ExportRow[] = [];
    let cursor: string | null = null;
    while (rows.length < EXPORT_ROW_MAX) {
      const page = await this.fetchResponsePage(businessId, campaignId, Math.min(EXPORT_PAGE, EXPORT_ROW_MAX - rows.length), cursor);
      rows.push(...page.items);
      cursor = page.nextCursor;
      if (!cursor) return { rows, truncated: false };
    }
    return { rows, truncated: cursor !== null };
  }

  private async fetchResponsePage(businessId: string, campaignId: string, limit: number, cursorInput: string | null | undefined): Promise<{ items: ExportRow[]; nextCursor: string | null }> {
    const after = decodeCursor(cursorInput);
    const page = await this.db.execute(sql`
      select p.id, p.completed_at, p.source from survey_participations p
       where p.campaign_id = ${campaignId}::uuid and p.business_id = ${businessId}::uuid and p.status = 'completed' and p.completed_at is not null
         ${after ? sql`and (p.completed_at, p.id) < (${after.at}::timestamptz, ${after.id}::uuid)` : sql``}
       order by p.completed_at desc, p.id desc limit ${limit + 1}`);
    const rows = page.rows as Row[];
    const more = rows.length > limit;
    const slice = more ? rows.slice(0, limit) : rows;
    const ids = slice.map((r) => String(r.id));
    const answers = ids.length
      ? await this.db.execute(sql`
          select a.participation_id, a.question_key, a.question_label, a.question_type, a.value, q.position
            from survey_answers a join survey_questions q on q.id = a.question_id
           where a.participation_id in (${sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `)})
           order by q.position asc`)
      : { rows: [] as Row[] };
    const byParticipation = new Map<string, ExportAnswer[]>();
    for (const a of answers.rows as Row[]) {
      const list = byParticipation.get(String(a.participation_id)) ?? [];
      list.push({ key: String(a.question_key), label: String(a.question_label), type: String(a.question_type), value: a.value, position: num(a.position) });
      byParticipation.set(String(a.participation_id), list);
    }
    const last = slice[slice.length - 1];
    return {
      items: slice.map((r) => ({ ref: String(r.id).slice(0, 8), completedAt: iso(r.completed_at) as string, source: String(r.source), answers: byParticipation.get(String(r.id)) ?? [] })),
      nextCursor: more && last ? encodeCursor(iso(last.completed_at) as string, String(last.id)) : null,
    };
  }

  async analytics(businessId: string, campaignId: string): Promise<CampaignAnalytics> {
    await this.assertCampaign(businessId, campaignId);
    const [totals, daily, sources, questions, satisfaction] = await Promise.all([
      this.db.execute(sql`
        select count(*)::int as started, count(*) filter (where status = 'completed')::int as completed
          from survey_participations where campaign_id = ${campaignId}::uuid and business_id = ${businessId}::uuid`),
      this.db.execute(sql`
        select to_char(date_trunc('day', completed_at at time zone 'UTC'), 'YYYY-MM-DD') as day, count(*)::int as completed
          from survey_participations
         where campaign_id = ${campaignId}::uuid and business_id = ${businessId}::uuid and status = 'completed' and completed_at >= now() - interval '30 days'
         group by 1 order by 1`),
      this.db.execute(sql`
        select source, count(*)::int as completed from survey_participations
         where campaign_id = ${campaignId}::uuid and business_id = ${businessId}::uuid and status = 'completed' group by source order by 2 desc`),
      this.db.execute(sql`
        select a.question_key, a.question_label, a.question_type, min(q.position) as position,
               count(*)::int as answered,
               avg(case when a.question_type in ('rating','number') and jsonb_typeof(a.value) = 'number' then (a.value #>> '{}')::numeric end) as average,
               (array_agg(q.options))[1] as q_options, (array_agg(q.validation))[1] as q_validation
          from survey_answers a
          join survey_participations p on p.id = a.participation_id
          join survey_questions q on q.id = a.question_id
         where p.campaign_id = ${campaignId}::uuid and p.business_id = ${businessId}::uuid and p.status = 'completed'
         group by a.question_key, a.question_label, a.question_type order by min(q.position)`),
      this.satisfaction(sql`p.campaign_id = ${campaignId}::uuid and p.business_id = ${businessId}::uuid`),
    ]);
    // SURVEY-01: raw answers (no identity, no participation id) feed the pure per-format adapters in shared-types.
    const raw = await this.db.execute(sql`
      select a.question_key, a.value, p.completed_at
        from survey_answers a join survey_participations p on p.id = a.participation_id
       where p.campaign_id = ${campaignId}::uuid and p.business_id = ${businessId}::uuid and p.status = 'completed'
       order by p.completed_at desc, a.id desc limit ${ANALYTICS_ANSWER_MAX + 1}`);
    const rawRows = raw.rows as Row[];
    const summaryTruncated = rawRows.length > ANALYTICS_ANSWER_MAX;
    const answersByKey = new Map<string, Array<{ value: unknown; at: string | null }>>();
    for (const r of rawRows.slice(0, ANALYTICS_ANSWER_MAX)) {
      const list = answersByKey.get(String(r.question_key)) ?? [];
      list.push({ value: r.value, at: iso(r.completed_at) });
      answersByKey.set(String(r.question_key), list);
    }
    const surveyFormat = await this.db.execute(sql`
      select s.format from survey_campaigns c join surveys s on s.id = c.survey_id where c.id = ${campaignId}::uuid and c.business_id = ${businessId}::uuid`);
    const distribution = await this.db.execute(sql`
      select a.question_key,
             case when a.question_type = 'multi_choice' then e.opt else (a.value #>> '{}') end as option,
             count(*)::int as count
        from survey_answers a
        join survey_participations p on p.id = a.participation_id
        left join lateral jsonb_array_elements_text(case when jsonb_typeof(a.value) = 'array' then a.value else '[]'::jsonb end) as e(opt) on a.question_type = 'multi_choice'
       where p.campaign_id = ${campaignId}::uuid and p.business_id = ${businessId}::uuid and p.status = 'completed'
         and a.question_type in ('single_choice','multi_choice','boolean','rating')
         and (a.question_type <> 'multi_choice' or e.opt is not null)
       group by 1, 2 order by 1, 2`);
    const byQuestion = new Map<string, Array<{ option: string; count: number }>>();
    for (const d of distribution.rows as Row[]) {
      const list = byQuestion.get(String(d.question_key)) ?? [];
      list.push({ option: String(d.option), count: num(d.count) });
      byQuestion.set(String(d.question_key), list);
    }
    const t = totals.rows[0] as Row;
    const started = num(t.started);
    const completed = num(t.completed);
    return {
      started, completed, completionRate: started > 0 ? Math.round((completed / started) * 1000) / 10 : null, satisfaction,
      daily: (daily.rows as Row[]).map((r) => ({ date: String(r.day), completed: num(r.completed) })),
      sources: (sources.rows as Row[]).map((r) => ({ source: String(r.source), completed: num(r.completed) })),
      questions: (questions.rows as Row[]).map((r) => ({
        key: String(r.question_key), label: String(r.question_label), type: String(r.question_type), answered: num(r.answered),
        average: r.average === null || r.average === undefined ? null : Math.round(Number(r.average) * 100) / 100,
        distribution: byQuestion.get(String(r.question_key)) ?? [],
        summary: summarizeAnswers(
          { key: String(r.question_key), label: String(r.question_label), type: String(r.question_type) as never, options: (r.q_options as string[] | null) ?? null, validation: (r.q_validation as Record<string, unknown> | null) ?? null },
          answersByKey.get(String(r.question_key)) ?? [],
          // Aggregates never carry a respondent's own words: the individual-response permission has its own endpoint.
          { includeText: false },
        ),
      })),
      summaryTruncated,
      format: (surveyFormat.rows[0] as Row | undefined)?.format ? String((surveyFormat.rows[0] as Row).format) : null,
    };
  }

  /** Mean rating across rating answers, normalised to 0 to 100 per question by its own min/max (default 1 to 5). Null when there are no ratings. */
  private async satisfaction(where: ReturnType<typeof sql>): Promise<number | null> {
    const r = await this.db.execute(sql`
      select avg( ((a.value #>> '{}')::numeric - coalesce((q.validation ->> 'min')::numeric, ${DEFAULT_RATING_MIN}::numeric))
                  / nullif(coalesce((q.validation ->> 'max')::numeric, ${DEFAULT_RATING_MAX}::numeric) - coalesce((q.validation ->> 'min')::numeric, ${DEFAULT_RATING_MIN}::numeric), 0) ) as score
        from survey_answers a
        join survey_participations p on p.id = a.participation_id
        join survey_questions q on q.id = a.question_id
       where ${where} and p.status = 'completed' and a.question_type = 'rating' and jsonb_typeof(a.value) = 'number'`);
    const score = (r.rows[0] as Row | undefined)?.score;
    return score === null || score === undefined ? null : Math.round(Number(score) * 1000) / 10;
  }

  private async assertCampaign(businessId: string, campaignId: string): Promise<void> {
    const r = await this.db.execute(sql`select 1 from survey_campaigns where id = ${campaignId}::uuid and business_id = ${businessId}::uuid`);
    if (r.rows.length === 0) throw new AppError('Survey campaign not found.', 404, 'SURVEY_CAMPAIGN_NOT_FOUND');
  }
}

function encodeCursor(at: string, id: string): string {
  return Buffer.from(`${at}|${id}`).toString('base64url');
}

function decodeCursor(cursor: string | null | undefined): { at: string; id: string } | null {
  if (!cursor) return null;
  try {
    const [at, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
    if (!at || !id || Number.isNaN(Date.parse(at)) || !/^[0-9a-f-]{36}$/i.test(id)) throw new Error('bad');
    return { at, id };
  } catch {
    throw new AppError('Invalid cursor.', 400, 'VALIDATION_ERROR');
  }
}
