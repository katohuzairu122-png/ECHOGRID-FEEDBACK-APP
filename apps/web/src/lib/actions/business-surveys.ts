'use server';

import { getActiveBusiness } from '@/lib/business';
import { apiFetch, ApiError } from '@/lib/api-client';
import { parseDraft, toCampaignPayload, toFormatVersionPayload, toVersionPayload, validateDraft } from '@/lib/survey-builder';

/**
 * SURVEYS-FINAL-01 business survey actions. Authorization is the API's (survey:manage on every write, business-scoped); these only
 * shape the calls. A 'use server' module may export async functions only, so nothing else is exported here.
 *
 * Save draft = create the survey (or a new version of an existing one) and stop. Publish = also publish that version, create the
 * campaign and open it. A failure part-way keeps whatever was already saved and says which step failed, so nothing is silently lost.
 */
export interface SurveyActionState {
  ok?: boolean;
  surveyId?: string;
  campaignId?: string;
  /** Translation key under dashboard.surveys.errors. */
  error?: 'invalid' | 'forbidden' | 'conflict' | 'unavailable' | 'noBusiness';
  /** Set when the survey itself was saved but a later step failed. */
  savedSurveyId?: string;
}

function failure(err: unknown): NonNullable<SurveyActionState['error']> {
  // Status and code only: never answers, names or identifiers.
  console.warn(JSON.stringify({ event: 'survey_action_failed', status: err instanceof ApiError ? err.status : null, code: err instanceof ApiError ? (err.code ?? null) : null }));
  if (err instanceof ApiError) {
    if (err.status === 401 || err.status === 403) return 'forbidden';
    if (err.status === 409) return 'conflict';
    if (err.status === 400 || err.status === 404 || err.status === 422) return 'invalid';
  }
  return 'unavailable';
}

export async function saveSurveyAction(_prev: SurveyActionState, form: FormData): Promise<SurveyActionState> {
  const business = await getActiveBusiness();
  if (!business) return { error: 'noBusiness' };
  const draft = parseDraft(form.get('draft'));
  if (!draft || validateDraft(draft).length > 0) return { error: 'invalid' };
  // The button decides: only an explicit publish intent opens the campaign.
  draft.publishNow = form.get('intent') === 'publish';

  const opts = { businessId: business.id, cache: 'no-store' as const };
  let surveyId = draft.surveyId;
  try {
    if (!surveyId) {
      const created = await apiFetch<{ id: string }>('/surveys', { ...opts, method: 'POST', body: JSON.stringify({ name: draft.name.trim(), ...(draft.mode === 'format' && draft.format ? { format: draft.format } : {}) }) });
      surveyId = created.id;
    }
    const created = await apiFetch<{ version: { id: string } }>(`/surveys/${surveyId}/versions`, { ...opts, method: 'POST', body: JSON.stringify(draft.mode === 'format' ? toFormatVersionPayload(draft) : toVersionPayload(draft)) });
    const version = created.version;
    if (!draft.publishNow) return { ok: true, surveyId };
    await apiFetch(`/surveys/${surveyId}/versions/${version.id}/publish`, { ...opts, method: 'POST' });
    const campaign = await apiFetch<{ id: string }>('/surveys/campaigns', { ...opts, method: 'POST', body: JSON.stringify(toCampaignPayload(draft, version.id)) });
    await apiFetch(`/surveys/campaigns/${campaign.id}/activate`, { ...opts, method: 'POST' });
    return { ok: true, surveyId, campaignId: campaign.id };
  } catch (err) {
    return { error: failure(err), ...(surveyId ? { savedSurveyId: surveyId } : {}) };
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Pause or close a survey, or pause, close or open a campaign. Closed is final (the API refuses to reopen it). */
export async function surveyLifecycleAction(_prev: SurveyActionState, form: FormData): Promise<SurveyActionState> {
  const business = await getActiveBusiness();
  if (!business) return { error: 'noBusiness' };
  const kind = String(form.get('kind') ?? '');
  const op = String(form.get('op') ?? '');
  const id = String(form.get('id') ?? '');
  const allowed = kind === 'survey' ? ['pause', 'close'] : kind === 'campaign' ? ['activate', 'pause', 'close'] : [];
  if (!UUID.test(id) || !allowed.includes(op)) return { error: 'invalid' };
  try {
    await apiFetch(`/surveys${kind === 'campaign' ? '/campaigns' : ''}/${id}/${op}`, { businessId: business.id, method: 'POST', cache: 'no-store' });
    return { ok: true };
  } catch (err) {
    return { error: failure(err) };
  }
}
