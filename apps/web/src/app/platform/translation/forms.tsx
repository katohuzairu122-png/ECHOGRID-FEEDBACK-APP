'use client';

import { useActionState, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { BATCH_2_DRAFT_LOCALES, TRANSLATION_TEXT_MAX } from '@echo-grid-feedback/shared-types';
import { Button, Input, Label, Select, Textarea } from '@/components/ui';
import { createTranslationCorrectionAction, transitionTranslationCorrectionAction, type TranslationActionState } from '@/lib/actions/translation-governance';

const INITIAL: TranslationActionState = {};

function feedback(t: ReturnType<typeof useTranslations>, tq: ReturnType<typeof useTranslations>, state: TranslationActionState): string | null {
  if (state.ok) return tq('saved');
  switch (state.error) {
    case 'illegal': return tq('errIllegal');
    case 'admin': return t('errAdmin');
    case 'approver': return t('errApprover');
    case 'revision': return t('errRevision');
    case 'invalid': return tq('errInvalid');
    case 'unavailable': return tq('errUnavailable');
    default: return null;
  }
}

/** Propose a correction. Controlled fields, remounted after every completed action (React 19 resets uncontrolled fields); the status line sits outside the remounted form. */
export function CreateCorrectionForm() {
  const t = useTranslations('platform.console.translation');
  const tq = useTranslations('platform.console.quality');
  const [state, action, pending] = useActionState(createTranslationCorrectionAction, INITIAL);
  const [locale, setLocale] = useState('');
  const [key, setKey] = useState('');
  const [text, setText] = useState('');
  const [epoch, setEpoch] = useState(0);
  useEffect(() => { if (state.ok) { setLocale(''); setKey(''); setText(''); } setEpoch((n) => n + 1); }, [state]);
  return (
    <section aria-labelledby="tc-create" className="flex flex-col gap-3 rounded-lg border border-neutral-300 bg-white p-4">
      <h2 id="tc-create" className="text-base font-semibold text-neutral-900">{t('createTitle')}</h2>
      <form key={epoch} action={action} className="flex flex-col gap-3">
        <div><Label htmlFor="tc-locale">{tq('filterLanguage')}</Label>
          <Select id="tc-locale" name="locale" value={locale} required onChange={(e) => setLocale(e.target.value)}>
            <option value="" disabled>{tq('filterLanguage')}</option>{BATCH_2_DRAFT_LOCALES.map((l) => <option key={l} value={l}>{l}</option>)}
          </Select></div>
        <div><Label htmlFor="tc-key">{t('createKey')}</Label>
          <Input id="tc-key" name="translationKey" value={key} dir="ltr" maxLength={160} required autoComplete="off" spellCheck={false} onChange={(e) => setKey(e.target.value)} /></div>
        <div><Label htmlFor="tc-text">{t('createText')}</Label>
          <Textarea id="tc-text" name="proposedText" value={text} maxLength={TRANSLATION_TEXT_MAX} required onChange={(e) => setText(e.target.value)} /></div>
        <Button type="submit" disabled={pending || locale === '' || key === '' || text === ''}>{t('createSubmit')}</Button>
      </form>
      <div role="status" aria-live="polite" className="min-h-5 text-sm">{feedback(t, tq, state)}</div>
    </section>
  );
}

/** Move a correction along its workflow. The order, the administrator-only steps and the approver rule are enforced by the API; this only lists the next statuses. */
export function CorrectionTransitionForm({ id, options }: { id: string; options: readonly string[] }) {
  const t = useTranslations('platform.console.translation');
  const tq = useTranslations('platform.console.quality');
  const [state, action, pending] = useActionState(transitionTranslationCorrectionAction, INITIAL);
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  const [reference, setReference] = useState('');
  const [epoch, setEpoch] = useState(0);
  useEffect(() => { if (state.ok) { setTo(''); setNote(''); setReference(''); } setEpoch((n) => n + 1); }, [state]);
  if (options.length === 0) return null;
  return (
    <section aria-labelledby={`ct-${id}`} className="flex flex-col gap-3 rounded-lg border border-neutral-300 bg-white p-4">
      <h2 id={`ct-${id}`} className="text-base font-semibold text-neutral-900">{tq('formTitle')}</h2>
      <form key={epoch} action={action} className="flex flex-col gap-3">
        <input type="hidden" name="id" value={id} />
        <div><Label htmlFor={`ct-to-${id}`}>{tq('formTo')}</Label>
          <Select id={`ct-to-${id}`} name="to" value={to} required onChange={(e) => setTo(e.target.value)}>
            <option value="" disabled>{tq('formTo')}</option>{options.map((s) => <option key={s} value={s}>{t(`statuses.${s}` as 'statuses.REPORTED')}</option>)}
          </Select></div>
        {to === 'RELEASED' && (
          <div><Label htmlFor={`ct-ref-${id}`}>{t('formRelease')}</Label>
            <Input id={`ct-ref-${id}`} name="releaseReference" value={reference} dir="ltr" required maxLength={200} onChange={(e) => setReference(e.target.value)} /></div>
        )}
        <div><Label htmlFor={`ct-note-${id}`}>{tq('formNote')}</Label>
          <Textarea id={`ct-note-${id}`} name="note" value={note} maxLength={1000} required={to === 'REJECTED'} onChange={(e) => setNote(e.target.value)} /></div>
        <Button type="submit" disabled={pending || to === ''}>{tq('formSubmit')}</Button>
      </form>
      <div role="status" aria-live="polite" className="min-h-5 text-sm">{feedback(t, tq, state)}</div>
    </section>
  );
}
