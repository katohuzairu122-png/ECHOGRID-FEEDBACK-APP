import { describe, expect, it } from 'vitest';
import { emptyDraft, lengthTier, moveItem, newUid, parseDraft, toCampaignPayload, toVersionPayload, validateDraft, type BuilderDraft } from './survey-builder';
import { SURVEY_TEMPLATES, applyTemplate } from './survey-templates';

const valid = (): BuilderDraft => ({ ...emptyDraft(), name: 'N', title: 'T', questions: [{ uid: newUid(), label: 'Q1', type: 'rating', required: true, options: [] }] });

describe('validateDraft', () => {
  it('accepts a minimal valid draft and rejects an empty one', () => {
    expect(validateDraft(valid())).toEqual([]);
    expect(validateDraft(emptyDraft()).map((i) => i.code)).toEqual(expect.arrayContaining(['nameRequired', 'titleRequired', 'labelRequired']));
  });
  it('flags choice questions without options and duplicates', () => {
    const d = valid();
    d.questions = [{ uid: 'a', label: 'C', type: 'single_choice', required: false, options: [' ', ''] }, { uid: 'b', label: 'D', type: 'multi_choice', required: false, options: ['x', 'x'] }];
    expect(validateDraft(d).map((i) => i.code)).toEqual(['optionsRequired', 'optionsDuplicate']);
  });
  it('checks dates and response target', () => {
    expect(validateDraft({ ...valid(), startsAt: '2026-12-02T10:00', endsAt: '2026-12-01T10:00' }).map((i) => i.code)).toContain('endBeforeStart');
    expect(validateDraft({ ...valid(), maxResponses: '0' }).map((i) => i.code)).toContain('badMaxResponses');
  });
});

describe('payloads', () => {
  it('derives API-valid unique keys and 1-5 rating bounds', () => {
    const d = valid();
    d.questions.push({ uid: 'x', label: 'Pick', type: 'single_choice', required: false, options: ['a', ' b '] });
    const p = toVersionPayload(d);
    expect(p.questions.map((q) => q.key)).toEqual(['q1', 'q2']);
    expect(p.questions[0]).toMatchObject({ validation: { min: 1, max: 5 } });
    expect(p.questions[1]).toMatchObject({ options: ['a', 'b'] });
    expect(p.questions.every((q) => /^[a-z][a-z0-9_]*$/.test(q.key))).toBe(true);
  });
  it('builds a campaign payload with only set optionals', () => {
    expect(toCampaignPayload(valid(), 'v1')).toEqual({ surveyVersionId: 'v1', name: 'N', audienceClass: 'customer', repeatPolicy: 'once_per_campaign', exposeInQrResolver: false });
    expect(toCampaignPayload({ ...valid(), maxResponses: '50' }, 'v1')).toMatchObject({ maxResponses: 50 });
  });
});

describe('helpers', () => {
  it('moveItem clamps and does not mutate', () => {
    const a = [1, 2, 3];
    expect(moveItem(a, 0, -1)).toEqual([1, 2, 3]);
    expect(moveItem(a, 0, 1)).toEqual([2, 1, 3]);
    expect(a).toEqual([1, 2, 3]);
  });
  it('lengthTier', () => { expect([lengthTier(2), lengthTier(5), lengthTier(12)]).toEqual(['short', 'standard', 'long']); });
  it('parseDraft round-trips and rejects hostile shapes', () => {
    const d = valid();
    const raw = JSON.stringify({ ...d, surveyId: '11111111-1111-1111-1111-111111111111' });
    expect(parseDraft(raw)?.surveyId).toBe('11111111-1111-1111-1111-111111111111');
    expect(parseDraft('not json')).toBeNull();
    expect(parseDraft(JSON.stringify({ ...d, audienceClass: 'admin' }))).toBeNull();
    expect(parseDraft(JSON.stringify({ ...d, questions: [{ label: 1 }] }))).toBeNull();
    expect(parseDraft(JSON.stringify({ ...d, surveyId: '../x' }))?.surveyId).toBeUndefined();
  });
});

describe('templates', () => {
  it('every template resolves to valid, editable questions', () => {
    for (const tpl of SURVEY_TEMPLATES) {
      const questions = applyTemplate(tpl, (k) => `[${k}]`);
      expect(questions.length).toBeGreaterThan(0);
      expect(validateDraft({ ...valid(), questions })).toEqual([]);
    }
  });
});

describe('SURVEY-01 format mode', () => {
  it('requires a chosen format and a valid configuration before saving', async () => {
    const { defaultFormatConfig } = await import('@echo-grid-feedback/shared-types');
    const draft = { ...emptyDraft(), mode: 'format' as const, name: 'N', title: 'T' };
    expect(validateDraft(draft).map((i) => i.code)).toContain('formatRequired');
    const withFormat = { ...draft, format: 'ranking' as const, formatConfig: defaultFormatConfig('ranking') };
    expect(validateDraft(withFormat).some((i) => i.code === 'formatInvalid')).toBe(true);
    const cfg = defaultFormatConfig('yes_no');
    (cfg.questions[0] as { text: string }).text = 'Recommend us?';
    expect(validateDraft({ ...draft, format: 'yes_no' as const, formatConfig: cfg })).toEqual([]);
  });

  it('round-trips format fields through the posted draft and refuses a format draft without configuration', async () => {
    const { defaultFormatConfig } = await import('@echo-grid-feedback/shared-types');
    const cfg = defaultFormatConfig('checklist');
    const draft = { ...emptyDraft(), mode: 'format' as const, format: 'checklist' as const, formatConfig: cfg, name: 'N', title: 'T' };
    const parsed = parseDraft(JSON.stringify(draft));
    expect(parsed?.mode).toBe('format');
    expect(parsed?.format).toBe('checklist');
    expect(parseDraft(JSON.stringify({ ...draft, formatConfig: null }))).toBeNull();
    expect(parseDraft(JSON.stringify({ ...draft, format: 'bogus' }))).toBeNull();
  });
});
