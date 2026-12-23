import { describe, expect, it } from 'vitest';
import {
  SURVEY_FORMAT_IDS, checkAnswer, compileFormatConfig, defaultFormatConfig, getSurveyFormat, summarizeAnswers,
  type EngineQuestionLike, type SurveyFormatId,
} from '@echo-grid-feedback/shared-types';

const filled = (format: SurveyFormatId) => {
  const cfg = defaultFormatConfig(format);
  const q = cfg.questions[0] as unknown as Record<string, unknown>;
  q.text = 'How was it?';
  if (Array.isArray(q.options)) (q.options as Array<{ label: string }>).forEach((o, i) => { o.label = `Option ${i + 1}`; });
  return cfg;
};
const engine = (format: SurveyFormatId, edit?: (q: Record<string, unknown>) => void): EngineQuestionLike & { options: string[] | null } => {
  const cfg = filled(format);
  if (edit) edit(cfg.questions[0] as unknown as Record<string, unknown>);
  const compiled = compileFormatConfig(format, cfg);
  if (!compiled.ok) throw new Error(JSON.stringify(compiled.issues));
  const q = compiled.questions[0]!;
  return { type: q.type, required: q.required, options: q.options ?? null, validation: (q.validation ?? null) as Record<string, unknown> | null };
};

describe('SURVEY-01 format registry', () => {
  it('registers the seven stable format ids, each compiling its default configuration into engine questions', () => {
    expect(SURVEY_FORMAT_IDS).toEqual(['multiple_choice', 'yes_no', 'rating_scale', 'open_ended', 'checklist', 'visual_reaction', 'ranking']);
    for (const id of SURVEY_FORMAT_IDS) {
      const compiled = compileFormatConfig(id, filled(id));
      expect(compiled.ok, id).toBe(true);
      if (compiled.ok) {
        expect(compiled.config.schemaVersion).toBe(1);
        for (const q of compiled.questions) expect(getSurveyFormat(id).engineTypes).toContain(q.type);
      }
    }
  });

  it('refuses a configuration of another version or with unknown structure', () => {
    expect(compileFormatConfig('yes_no', { schemaVersion: 2, questions: [] }).ok).toBe(false);
    expect(compileFormatConfig('ranking', { schemaVersion: 1, questions: [] }).ok).toBe(false);
    expect(compileFormatConfig('ranking', 'nope').ok).toBe(false);
  });

  it('rejects duplicate option labels (whitespace and case variants) in every option format', () => {
    for (const id of ['multiple_choice', 'checklist', 'ranking'] as const) {
      const cfg = filled(id);
      const q = cfg.questions[0] as unknown as { options: Array<{ label: string }> };
      q.options[0]!.label = 'Tea';
      q.options[1]!.label = ' tea ';
      const res = compileFormatConfig(id, cfg);
      expect(res.ok, id).toBe(false);
    }
  });

  it('enforces semantic rules: rating range, stars, short text, checklist bounds, partial ranking', () => {
    const rating = (edit: (q: Record<string, unknown>) => void) => { const c = filled('rating_scale'); edit(c.questions[0] as unknown as Record<string, unknown>); return compileFormatConfig('rating_scale', c).ok; };
    expect(rating((q) => { q.max = 1; })).toBe(false);
    expect(rating((q) => { q.max = 10; q.min = 0; })).toBe(false); // 11 points
    expect(rating((q) => { q.display = 'star'; q.min = 0; })).toBe(false);
    expect(rating((q) => { q.max = 10; })).toBe(true);
    const oe = filled('open_ended'); Object.assign(oe.questions[0]!, { mode: 'short', maxLength: 1000 });
    expect(compileFormatConfig('open_ended', oe).ok).toBe(false);
    const cl = filled('checklist'); Object.assign(cl.questions[0]!, { maxSelections: 9 });
    expect(compileFormatConfig('checklist', cl).ok).toBe(false);
    const rk = filled('ranking'); Object.assign(rk.questions[0]!, { rankAll: false });
    expect(compileFormatConfig('ranking', rk).ok).toBe(false);
    Object.assign(rk.questions[0]!, { rankAll: false, maxRanked: 2 });
    expect(compileFormatConfig('ranking', rk).ok).toBe(true);
  });

  it('maps formats onto engine types without a second engine', () => {
    expect(engine('multiple_choice').type).toBe('single_choice');
    expect(engine('yes_no').options).toEqual(['Yes', 'No']);
    expect(engine('yes_no', (q) => { q.includeNotSure = true; q.labels = { yes: 'Yes', no: 'No', notSure: 'Not sure' }; }).options).toEqual(['Yes', 'No', 'Not sure']);
    expect(engine('rating_scale').type).toBe('rating');
    expect(engine('open_ended').type).toBe('textarea');
    expect(engine('open_ended', (q) => { q.mode = 'short'; q.maxLength = 100; }).type).toBe('text');
    expect(engine('checklist').type).toBe('multi_choice');
    expect(engine('visual_reaction').options).toHaveLength(5);
    expect(engine('visual_reaction').validation?.symbols).toHaveLength(5);
    expect(engine('ranking').type).toBe('ranking');
  });
});

describe('SURVEY-01 answer validation and normalization', () => {
  it('multiple choice, yes/no and reaction accept exactly one listed option', () => {
    const mc = engine('multiple_choice');
    expect(checkAnswer(mc, 'Option 2').ok).toBe(true);
    expect(checkAnswer(mc, 'Other').ok).toBe(false);
    expect(checkAnswer(mc, ['Option 1']).ok).toBe(false);
    expect(checkAnswer(engine('yes_no'), 'Yes').ok).toBe(true);
    expect(checkAnswer(engine('yes_no'), 'Maybe').ok).toBe(false);
    expect(checkAnswer(engine('visual_reaction'), 'Happy').ok).toBe(true);
    expect(checkAnswer(engine('visual_reaction'), '🙂').ok).toBe(false);
  });

  it('rating enforces bounds, integers and the step', () => {
    const r = engine('rating_scale', (q) => { q.min = 0; q.max = 10; q.step = 2; });
    expect(checkAnswer(r, 4).ok).toBe(true);
    expect(checkAnswer(r, 5).ok).toBe(false);
    expect(checkAnswer(r, 12).ok).toBe(false);
    expect(checkAnswer(r, '4').ok).toBe(false);
    expect(checkAnswer(engine('rating_scale'), 3.5).ok).toBe(false);
  });

  it('open-ended trims, then enforces the limits', () => {
    const o = engine('open_ended', (q) => { q.minLength = 3; q.maxLength = 10; q.required = true; });
    expect(checkAnswer(o, '  hello  ')).toEqual({ ok: true, value: 'hello' });
    expect(checkAnswer(o, '  ab  ').ok).toBe(false);
    expect(checkAnswer(o, '12345678901').ok).toBe(false);
    expect(checkAnswer(o, '   ').ok).toBe(false);
    expect(checkAnswer(engine('open_ended'), '   ')).toEqual({ ok: true, value: '' });
  });

  it('checklist enforces unique options and the min/max selections', () => {
    const c = engine('checklist', (q) => { q.minSelections = 1; q.maxSelections = 2; });
    expect(checkAnswer(c, ['Option 1']).ok).toBe(true);
    expect(checkAnswer(c, ['Option 1', 'Option 2', 'Option 1']).ok).toBe(false);
    expect(checkAnswer(c, ['Option 1', 'Option 2', 'x']).ok).toBe(false);
    expect(checkAnswer({ ...c, options: ['A', 'B', 'C'] }, ['A', 'B', 'C']).ok).toBe(false);
    expect(checkAnswer(c, []).ok).toBe(false);
  });

  it('ranking requires every option exactly once, or exactly maxRanked for a partial ranking, and keeps the order', () => {
    const rk = engine('ranking');
    expect(checkAnswer(rk, ['Option 3', 'Option 1', 'Option 2'])).toEqual({ ok: true, value: ['Option 3', 'Option 1', 'Option 2'] });
    expect(checkAnswer(rk, ['Option 3', 'Option 1']).ok).toBe(false);
    expect(checkAnswer(rk, ['Option 1', 'Option 1', 'Option 2']).ok).toBe(false);
    expect(checkAnswer(rk, ['Option 1', 'Option 2', 'Elsewhere']).ok).toBe(false);
    const partial = engine('ranking', (q) => { q.rankAll = false; q.maxRanked = 2; });
    expect(checkAnswer(partial, ['Option 2', 'Option 3']).ok).toBe(true);
    expect(checkAnswer(partial, ['Option 2']).ok).toBe(false);
  });
});

describe('SURVEY-01 analytics adapters', () => {
  const q = (format: SurveyFormatId, edit?: (x: Record<string, unknown>) => void) => ({ key: 'q1', label: 'L', ...engine(format, edit) });
  const answers = (...values: unknown[]) => values.map((value, i) => ({ value, at: `2026-01-0${i + 1}T00:00:00Z` }));

  it('choice summaries keep configured order, include zero counts and percentages of answers', () => {
    const s = summarizeAnswers(q('multiple_choice'), answers('Option 2', 'Option 2', 'Option 1'));
    expect(s.kind).toBe('choice');
    if (s.kind === 'choice') {
      expect(s.options.map((o) => o.option)).toEqual(['Option 1', 'Option 2']);
      expect(s.options.map((o) => o.count)).toEqual([1, 2]);
      expect(s.options[1]!.percent).toBe(66.7);
      expect(s.answered).toBe(3);
    }
    const empty = summarizeAnswers(q('yes_no'), []);
    if (empty.kind === 'choice') expect(empty.options.every((o) => o.percent === null)).toBe(true);
  });

  it('checklist percentages are of respondents and may exceed 100 in total', () => {
    const s = summarizeAnswers(q('checklist'), answers(['Option 1', 'Option 2'], ['Option 1']));
    if (s.kind !== 'multi') throw new Error('kind');
    expect(s.options.map((o) => o.percent)).toEqual([100, 50]);
    expect(s.totalsExceedHundred).toBe(true);
  });

  it('rating summary has the full scale distribution, mean and median, and no figures without data', () => {
    const s = summarizeAnswers(q('rating_scale'), answers(5, 4, 4, 1));
    if (s.kind !== 'scale') throw new Error('kind');
    expect(s.points.map((p) => p.count)).toEqual([1, 0, 0, 2, 1]);
    expect(s.mean).toBe(3.5);
    expect(s.median).toBe(4);
    const none = summarizeAnswers(q('rating_scale'), []);
    if (none.kind === 'scale') { expect(none.mean).toBeNull(); expect(none.median).toBeNull(); }
  });

  it('open-ended reports only the count unless the caller may read individual responses', () => {
    const s = summarizeAnswers(q('open_ended'), answers('first', 'second'));
    if (s.kind !== 'text') throw new Error('kind');
    expect(s).toMatchObject({ answered: 2, redacted: true, responses: [] });
    expect(JSON.stringify(s)).not.toContain('first');
  });

  it('open-ended lists the newest answers first, capped, with no identity, when text is permitted', () => {
    const s = summarizeAnswers(q('open_ended'), answers('first', '', 'third'), { includeText: true });
    if (s.kind !== 'text') throw new Error('kind');
    expect(s.responses.map((r) => r.text)).toEqual(['third', 'first']);
    expect(Object.keys(s.responses[0]!).sort()).toEqual(['at', 'text']);
  });

  it('ranking reports mean rank, rank counts and says which end is the top', () => {
    const s = summarizeAnswers(q('ranking', (x) => { x.topLabel = 'Most important'; }), answers(
      ['Option 1', 'Option 2', 'Option 3'], ['Option 2', 'Option 1', 'Option 3'], ['Option 1', 'Option 3', 'Option 2']));
    if (s.kind !== 'ranking') throw new Error('kind');
    expect(s.method).toBe('mean_rank');
    expect(s.topLabel).toBe('Most important');
    const byOption = Object.fromEntries(s.options.map((o) => [o.option, o]));
    expect(byOption['Option 1']!.meanRank).toBe(1.33);
    expect(byOption['Option 1']!.rankCounts).toEqual([2, 1, 0]);
    expect(s.options[0]!.option).toBe('Option 1');
    expect(s.answered).toBe(3);
  });
});
