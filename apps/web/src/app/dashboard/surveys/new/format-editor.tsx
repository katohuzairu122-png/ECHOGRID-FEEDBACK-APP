'use client';

import { useTranslations } from 'next-intl';
import {
  getSurveyFormat, SURVEY_FORMAT_MAX_QUESTIONS, type ChecklistQuestionConfig, type FormatQuestionConfig, type MultipleChoiceQuestionConfig,
  type OpenEndedQuestionConfig, type RankingQuestionConfig, type RatingQuestionConfig, type SurveyFormatConfig, type SurveyFormatId,
  type VisualReactionQuestionConfig, type YesNoQuestionConfig,
} from '@echo-grid-feedback/shared-types';

const field = 'min-h-11 w-full rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm';
const smallBtn = 'min-h-11 min-w-11 rounded-md border border-neutral-300 px-2 text-sm disabled:opacity-40';
type Tr = (key: string, values?: Record<string, string | number>) => string;

const nextId = (prefix: string, ids: string[]) => `${prefix}${Math.max(0, ...ids.map((id) => Number(id.slice(prefix.length)) || 0)) + 1}`;
const numberOr = (raw: string, fallback: number) => (raw.trim() === '' || Number.isNaN(Number(raw)) ? fallback : Math.trunc(Number(raw)));

/** Seeds locale-appropriate default wording into a freshly chosen format (the business edits it afterwards). */
export function seededFormatConfig(format: SurveyFormatId, t: Tr): SurveyFormatConfig {
  const q = getSurveyFormat(format).defaultQuestion('q1') as unknown as Record<string, unknown>;
  if (format === 'yes_no') q.labels = { yes: t('defaults.yes'), no: t('defaults.no'), notSure: t('defaults.notSure') };
  if (format === 'rating_scale') { q.lowLabel = t('defaults.ratingLow'); q.highLabel = t('defaults.ratingHigh'); }
  if (format === 'ranking') { q.topLabel = t('defaults.rankTop'); q.bottomLabel = t('defaults.rankBottom'); }
  if (format === 'visual_reaction') (q.reactionSet as Array<{ label: string }>).forEach((r, i) => { r.label = t(`defaults.reaction${i + 1}`); });
  return { schemaVersion: 1, questions: [q as unknown as FormatQuestionConfig] };
}

function OptionList({ options, onChange, t, min }: { options: Array<{ id: string; label: string }>; onChange: (next: Array<{ id: string; label: string }>) => void; t: Tr; min: number }) {
  const move = (from: number, delta: -1 | 1) => {
    const to = from + delta;
    if (to < 0 || to >= options.length) return;
    const next = [...options]; const [item] = next.splice(from, 1); next.splice(to, 0, item!); onChange(next);
  };
  return (
    <div className="flex flex-col gap-2">
      {options.map((o, i) => (
        <div key={o.id} className="flex items-center gap-2">
          <input className={field} value={o.label} maxLength={200} placeholder={t('editor.optionN', { n: i + 1 })} aria-label={t('editor.optionN', { n: i + 1 })} onChange={(e) => onChange(options.map((x) => (x.id === o.id ? { ...x, label: e.target.value } : x)))} />
          <button type="button" className={smallBtn} disabled={i === 0} onClick={() => move(i, -1)} aria-label={t('editor.moveUp')}><span aria-hidden="true">↑</span></button>
          <button type="button" className={smallBtn} disabled={i === options.length - 1} onClick={() => move(i, 1)} aria-label={t('editor.moveDown')}><span aria-hidden="true">↓</span></button>
          <button type="button" className={smallBtn} disabled={options.length <= min} onClick={() => onChange(options.filter((x) => x.id !== o.id))} aria-label={t('editor.removeOption')}><span aria-hidden="true">✕</span></button>
        </div>
      ))}
      <button type="button" className="min-h-11 w-fit rounded-md border border-neutral-300 px-3 text-sm" disabled={options.length >= 50} onClick={() => onChange([...options, { id: nextId('o', options.map((x) => x.id)), label: '' }])}>{t('editor.addOption')}</button>
    </div>
  );
}

const Check = ({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) => (
  <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />{label}</label>
);
const Text = ({ label, value, onChange, max = 200, className = '' }: { label: string; value: string; onChange: (v: string) => void; max?: number; className?: string }) => (
  <label className={`flex flex-col gap-1 text-sm ${className}`}>{label}<input className={field} value={value} maxLength={max} onChange={(e) => onChange(e.target.value)} /></label>
);
const Num = ({ label, value, onChange, min, max }: { label: string; value: number; onChange: (v: number) => void; min: number; max: number }) => (
  <label className="flex flex-col gap-1 text-sm">{label}<input className={field} type="number" inputMode="numeric" min={min} max={max} value={value} onChange={(e) => onChange(numberOr(e.target.value, min))} /></label>
);

function Settings({ format, q, set, t }: { format: SurveyFormatId; q: FormatQuestionConfig; set: (patch: Partial<FormatQuestionConfig>) => void; t: Tr }) {
  const p = set as (patch: Record<string, unknown>) => void;
  switch (format) {
    case 'multiple_choice': {
      const c = q as MultipleChoiceQuestionConfig;
      return <><OptionList options={c.options} t={t} min={2} onChange={(options) => p({ options })} /><Check checked={c.randomize === true} onChange={(randomize) => p({ randomize })} label={t('editor.randomize')} /></>;
    }
    case 'yes_no': {
      const c = q as YesNoQuestionConfig;
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          <Text label={t('editor.labelYes')} value={c.labels.yes} onChange={(yes) => p({ labels: { ...c.labels, yes } })} />
          <Text label={t('editor.labelNo')} value={c.labels.no} onChange={(no) => p({ labels: { ...c.labels, no } })} />
          <Check checked={c.includeNotSure} onChange={(includeNotSure) => p({ includeNotSure })} label={t('editor.includeNotSure')} />
          {c.includeNotSure ? <Text label={t('editor.labelNotSure')} value={c.labels.notSure ?? ''} onChange={(notSure) => p({ labels: { ...c.labels, notSure } })} /> : null}
        </div>
      );
    }
    case 'rating_scale': {
      const c = q as RatingQuestionConfig;
      return (
        <div className="grid gap-3 sm:grid-cols-3">
          <Num label={t('editor.min')} value={c.min} min={0} max={9} onChange={(min) => p({ min })} />
          <Num label={t('editor.max')} value={c.max} min={1} max={10} onChange={(max) => p({ max })} />
          <Num label={t('editor.step')} value={c.step} min={1} max={9} onChange={(step) => p({ step })} />
          <Text label={t('editor.lowLabel')} value={c.lowLabel ?? ''} max={80} onChange={(lowLabel) => p({ lowLabel })} />
          <Text label={t('editor.highLabel')} value={c.highLabel ?? ''} max={80} onChange={(highLabel) => p({ highLabel })} />
          <label className="flex flex-col gap-1 text-sm">{t('editor.display')}
            <select className={field} value={c.display} onChange={(e) => p({ display: e.target.value })}><option value="number">{t('editor.displayNumber')}</option><option value="star">{t('editor.displayStar')}</option></select>
          </label>
        </div>
      );
    }
    case 'open_ended': {
      const c = q as OpenEndedQuestionConfig;
      return (
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="flex flex-col gap-1 text-sm">{t('editor.mode')}
            <select className={field} value={c.mode} onChange={(e) => p({ mode: e.target.value, maxLength: e.target.value === 'short' ? Math.min(c.maxLength, 200) : c.maxLength })}><option value="short">{t('editor.modeShort')}</option><option value="long">{t('editor.modeLong')}</option></select>
          </label>
          <Num label={t('editor.minLength')} value={c.minLength} min={0} max={4000} onChange={(minLength) => p({ minLength })} />
          <Num label={t('editor.maxLength')} value={c.maxLength} min={1} max={4000} onChange={(maxLength) => p({ maxLength })} />
          <Text className="sm:col-span-3" label={t('editor.placeholder')} value={c.placeholder ?? ''} onChange={(placeholder) => p({ placeholder })} />
        </div>
      );
    }
    case 'checklist': {
      const c = q as ChecklistQuestionConfig;
      return (
        <>
          <OptionList options={c.options} t={t} min={2} onChange={(options) => p({ options, maxSelections: Math.min(c.maxSelections, options.length) })} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Num label={t('editor.minSelections')} value={c.minSelections} min={0} max={50} onChange={(minSelections) => p({ minSelections })} />
            <Num label={t('editor.maxSelections')} value={c.maxSelections} min={1} max={50} onChange={(maxSelections) => p({ maxSelections })} />
          </div>
        </>
      );
    }
    case 'visual_reaction': {
      const c = q as VisualReactionQuestionConfig;
      const upd = (id: string, patch: Record<string, string>) => p({ reactionSet: c.reactionSet.map((r) => (r.id === id ? { ...r, ...patch } : r)) });
      return (
        <div className="flex flex-col gap-2">
          <p className="text-xs text-neutral-600">{t('editor.reactionHint')}</p>
          {c.reactionSet.map((r, i) => (
            <div key={r.id} className="flex items-end gap-2">
              <label className="flex w-20 flex-col gap-1 text-sm">{t('editor.symbol')}<input className={field} value={r.symbol} maxLength={16} onChange={(e) => upd(r.id, { symbol: e.target.value })} /></label>
              <Text className="flex-1" label={t('editor.reactionLabel', { n: i + 1 })} value={r.label} onChange={(label) => upd(r.id, { label })} />
              <button type="button" className={smallBtn} disabled={c.reactionSet.length <= 2} onClick={() => p({ reactionSet: c.reactionSet.filter((x) => x.id !== r.id) })} aria-label={t('editor.removeOption')}><span aria-hidden="true">✕</span></button>
            </div>
          ))}
          <button type="button" className="min-h-11 w-fit rounded-md border border-neutral-300 px-3 text-sm" disabled={c.reactionSet.length >= 7} onClick={() => p({ reactionSet: [...c.reactionSet, { id: nextId('r', c.reactionSet.map((x) => x.id)), symbol: '🙂', label: '' }] })}>{t('editor.addReaction')}</button>
        </div>
      );
    }
    case 'ranking': {
      const c = q as RankingQuestionConfig;
      return (
        <>
          <OptionList options={c.options} t={t} min={2} onChange={(options) => p({ options })} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Text label={t('editor.topLabel')} value={c.topLabel ?? ''} max={80} onChange={(topLabel) => p({ topLabel })} />
            <Text label={t('editor.bottomLabel')} value={c.bottomLabel ?? ''} max={80} onChange={(bottomLabel) => p({ bottomLabel })} />
            <Check checked={c.rankAll} onChange={(rankAll) => p({ rankAll, maxRanked: rankAll ? undefined : Math.max(2, Math.min(c.maxRanked ?? 3, c.options.length - 1)) })} label={t('editor.rankAll')} />
            {!c.rankAll ? <Num label={t('editor.maxRanked')} value={c.maxRanked ?? 3} min={2} max={20} onChange={(maxRanked) => p({ maxRanked })} /> : null}
          </div>
        </>
      );
    }
  }
}

/** Creator editor for one format: the common question fields plus the format's own settings. The server re-validates everything. */
export function FormatEditor({ format, config, onChange }: { format: SurveyFormatId; config: SurveyFormatConfig; onChange: (next: SurveyFormatConfig) => void }) {
  const t = useTranslations('loyalty.surveyFormats') as unknown as Tr;
  const questions = config.questions;
  const setQuestion = (index: number, patch: Partial<FormatQuestionConfig>) => onChange({ ...config, questions: questions.map((q, i) => (i === index ? ({ ...q, ...patch } as FormatQuestionConfig) : q)) });
  const move = (from: number, delta: -1 | 1) => {
    const to = from + delta;
    if (to < 0 || to >= questions.length) return;
    const next = [...questions]; const [item] = next.splice(from, 1); next.splice(to, 0, item!); onChange({ ...config, questions: next });
  };
  return (
    <div className="flex flex-col gap-4" data-testid="format-editor" data-format={format}>
      {questions.map((q, i) => (
        <div key={q.id} className="flex flex-col gap-3 rounded-lg border border-neutral-200 p-3" data-testid={`fq-${i}`}>
          <Text label={t('editor.questionN', { n: i + 1 })} value={q.text} max={500} onChange={(text) => setQuestion(i, { text })} />
          <Check checked={q.required} onChange={(required) => setQuestion(i, { required })} label={t('editor.required')} />
          <Settings format={format} q={q} set={(patch) => setQuestion(i, patch)} t={t} />
          <div className="flex flex-wrap gap-2">
            <button type="button" className={smallBtn} disabled={i === 0} onClick={() => move(i, -1)}>{t('editor.moveUp')}</button>
            <button type="button" className={smallBtn} disabled={i === questions.length - 1} onClick={() => move(i, 1)}>{t('editor.moveDown')}</button>
            <button type="button" className={smallBtn} disabled={questions.length === 1} onClick={() => onChange({ ...config, questions: questions.filter((_, j) => j !== i) })}>{t('editor.removeQuestion')}</button>
          </div>
        </div>
      ))}
      <button type="button" data-testid="fq-add" className="min-h-11 w-fit rounded-md border border-neutral-300 px-4 text-sm font-medium" disabled={questions.length >= SURVEY_FORMAT_MAX_QUESTIONS}
        onClick={() => onChange({ ...config, questions: [...questions, seededFormatConfig(format, t).questions[0]!].map((x, i, all) => (i === all.length - 1 ? ({ ...x, id: nextId('q', questions.map((y) => y.id)) } as FormatQuestionConfig) : x)) })}>{t('editor.addQuestion')}</button>
    </div>
  );
}
