import type { QuestionSummary } from '@echo-grid-feedback/shared-types';
/**
 * Business survey hosting (S1, read-only). Mirrors the rows the staff routes GET /surveys and GET /surveys/campaigns
 * return for the caller's own business only. Presentation-only fields; no response data and no customer identity.
 */
export type BusinessSurveyStatus = 'draft' | 'published' | 'paused' | 'closed' | 'archived';
export type BusinessCampaignStatus = 'draft' | 'active' | 'paused' | 'closed';

export interface BusinessSurveyDto {
  id: string;
  name: string;
  status: BusinessSurveyStatus;
  createdAt: string;
  updatedAt: string;
}

export interface BusinessSurveyCampaignDto {
  id: string;
  surveyId: string;
  name: string;
  status: BusinessCampaignStatus;
  startsAt: string | null;
  endsAt: string | null;
  maxResponses: number | null;
}

export interface BusinessSurveysData {
  surveys: BusinessSurveyDto[];
  campaigns: BusinessSurveyCampaignDto[];
}

export type BusinessSurveysResult =
  | { status: 'ready'; data: BusinessSurveysData }
  | { status: 'forbidden' }
  | { status: 'unavailable' };

/** SURVEYS-FINAL-01: read-only insights (GET /surveys/overview, /campaigns/summary, /:id, /campaigns/:id/responses, /campaigns/:id/analytics). No customer identity anywhere. */
export interface SurveyOverviewDto {
  surveys: { total: number; published: number; draft: number; paused: number; closed: number };
  campaigns: { total: number; active: number };
  responses: { started: number; completed: number; completionRate: number | null };
  satisfaction: number | null;
  recent: Array<{ campaignId: string; campaignName: string; completedAt: string; source: string }>;
}

export interface SurveyCampaignSummaryDto extends BusinessSurveyCampaignDto {
  surveyVersionId: string;
  surveyFormat?: string | null;
  audienceClass: string;
  repeatPolicy: string;
  exposeInQrResolver: boolean;
  branchId: string | null;
  completed: number;
  started: number;
  pointsPerCompletion: number | null;
}

export interface SurveyQuestionDto {
  id: string;
  key: string;
  label: string;
  type: string;
  required: boolean;
  options: string[] | null;
  validation: Record<string, unknown> | null;
}

export interface SurveyDetailDto {
  id: string;
  name: string;
  status: BusinessSurveyStatus;
  /** SURVEY-01 primary format; null for a survey created before the format engine. */
  format: string | null;
  versions: Array<{ id: string; version: number; status: string; title: string; publishedAt: string | null; questionCount: number }>;
  latest: null | { id: string; version: number; status: string; title: string; description: string | null; formatConfig: Record<string, unknown> | null; questions: SurveyQuestionDto[] };
}

export interface SurveyResponsePageDto {
  items: Array<{ ref: string; completedAt: string; source: string; answers: Array<{ key: string; label: string; type: string; value: unknown }> }>;
  nextCursor: string | null;
}

/** SURVEYS-EXPORT-01: POST /surveys/campaigns/:id/responses/export. CSV text, capped at maxRows (newest first). */
export interface SurveyResponseExportDto {
  csv: string;
  rowCount: number;
  columns: number;
  truncated: boolean;
  maxRows: number;
}

export interface SurveyAnalyticsDto {
  started: number;
  completed: number;
  completionRate: number | null;
  satisfaction: number | null;
  daily: Array<{ date: string; completed: number }>;
  sources: Array<{ source: string; completed: number }>;
  questions: Array<{ key: string; label: string; type: string; answered: number; average: number | null; distribution: Array<{ option: string; count: number }>; summary?: QuestionSummary }>;
  /** True when the per-format summaries describe only the most recent answers. */
  summaryTruncated?: boolean;
  format?: string | null;
}

/** A section result that never shows a failure as an empty list or an invented number. */
export type SurveyLoad<T> = { status: 'ready'; data: T } | { status: 'forbidden' } | { status: 'unavailable' };
