import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiFetch = vi.fn();
vi.mock('@/lib/business', () => ({ getActiveBusiness: async () => ({ id: 'b1' }) }));
vi.mock('@/lib/api-client', () => ({
  apiFetch: (...args: unknown[]) => apiFetch(...args),
  ApiError: class ApiError extends Error { constructor(m: string, public status: number, public code?: string) { super(m); } },
}));

import { saveSurveyAction } from './business-surveys';
import { emptyDraft } from '@/lib/survey-builder';

const form = (intent: 'draft' | 'publish', over: Record<string, unknown> = {}) => {
  const d = { ...emptyDraft(), name: 'N', title: 'T', questions: [{ label: 'Q', type: 'rating', required: true, options: [] }], ...over };
  const f = new FormData(); f.set('draft', JSON.stringify(d)); f.set('intent', intent); return f;
};

describe('saveSurveyAction', () => {
  beforeEach(() => apiFetch.mockReset());

  it('saves a draft only: creates the survey and a version, never publishes or opens', async () => {
    apiFetch.mockResolvedValueOnce({ id: 's1' }).mockResolvedValueOnce({ version: { id: 'v1' }, questions: [] });
    expect(await saveSurveyAction({}, form('draft'))).toEqual({ ok: true, surveyId: 's1' });
    expect(apiFetch.mock.calls.map((c) => c[0])).toEqual(['/surveys', '/surveys/s1/versions']);
  });

  it('publishes with the version id taken from the real create-version response shape', async () => {
    apiFetch.mockResolvedValueOnce({ id: 's1' }).mockResolvedValueOnce({ version: { id: 'v1' }, questions: [] }).mockResolvedValueOnce({}).mockResolvedValueOnce({ id: 'c1' }).mockResolvedValueOnce({});
    expect(await saveSurveyAction({}, form('publish'))).toEqual({ ok: true, surveyId: 's1', campaignId: 'c1' });
    expect(apiFetch.mock.calls.map((c) => c[0])).toEqual(['/surveys', '/surveys/s1/versions', '/surveys/s1/versions/v1/publish', '/surveys/campaigns', '/surveys/campaigns/c1/activate']);
  });

  it('rejects an invalid draft without calling the API', async () => {
    expect(await saveSurveyAction({}, form('publish', { name: '' }))).toEqual({ error: 'invalid' });
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it('keeps what was saved when a later step fails and says so', async () => {
    const { ApiError } = await import('@/lib/api-client');
    apiFetch.mockResolvedValueOnce({ id: 's1' }).mockResolvedValueOnce({ version: { id: 'v1' }, questions: [] }).mockRejectedValueOnce(new ApiError('x', 409));
    expect(await saveSurveyAction({}, form('publish'))).toEqual({ error: 'conflict', savedSurveyId: 's1' });
  });
});
