'use client';

import { useActionState, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button, Label, Select, Textarea, Input } from '@/components/ui';
import { transitionQualityReportAction, type QualityActionState } from '@/lib/actions/quality-workspace';

const INITIAL: QualityActionState = {};

/** Staff status change. Controlled fields, remounted after every completed action (React 19 resets uncontrolled fields). Internal note and reporter message are separate boxes. */
export function TransitionForm({ id, options }: { id: string; options: readonly string[] }) {
  const t = useTranslations('platform.console.quality');
  const ts = useTranslations('common.reportIssue.statuses');
  const [state, action, pending] = useActionState(transitionQualityReportAction, INITIAL);
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  const [message, setMessage] = useState('');
  const [original, setOriginal] = useState('');
  const [epoch, setEpoch] = useState(0);
  useEffect(() => { if (state.ok) { setTo(''); setNote(''); setMessage(''); setOriginal(''); } setEpoch((n) => n + 1); }, [state]);
  const feedback = state.ok === 'saved' ? t('saved') : state.error === 'illegal' ? t('errIllegal') : state.error === 'verifier' ? t('errVerifier')
    : state.error === 'conflict' ? t('errConflict') : state.error === 'invalid' ? t('errInvalid') : state.error === 'unavailable' ? t('errUnavailable') : null;
  if (options.length === 0) return null;
  return (
    <section aria-labelledby={`tf-${id}`} className="flex flex-col gap-3 rounded-lg border border-neutral-300 bg-white p-4">
      <h2 id={`tf-${id}`} className="text-base font-semibold text-neutral-900">{t('formTitle')}</h2>
      <form key={epoch} action={action} className="flex flex-col gap-3">
        <input type="hidden" name="id" value={id} />
        <div>
          <Label htmlFor={`to-${id}`}>{t('formTo')}</Label>
          <Select id={`to-${id}`} name="to" value={to} required onChange={(e) => setTo(e.target.value)}>
            <option value="" disabled>{t('formTo')}</option>
            {options.map((s) => <option key={s} value={s}>{ts(s)}</option>)}
          </Select>
        </div>
        {to === 'DUPLICATE' && (
          <div>
            <Label htmlFor={`dup-${id}`}>{t('formDuplicateOf')}</Label>
            <Input id={`dup-${id}`} name="duplicateOfId" value={original} dir="ltr" required onChange={(e) => setOriginal(e.target.value)} />
          </div>
        )}
        <div>
          <Label htmlFor={`note-${id}`}>{t('formNote')}</Label>
          <Textarea id={`note-${id}`} name="note" value={note} maxLength={1000} required={to === 'REJECTED'} onChange={(e) => setNote(e.target.value)} />
        </div>
        <div>
          <Label htmlFor={`msg-${id}`}>{t('formPublicMessage')}</Label>
          <Textarea id={`msg-${id}`} name="publicMessage" value={message} maxLength={500} onChange={(e) => setMessage(e.target.value)} />
        </div>
        <Button type="submit" disabled={pending || to === ''}>{t('formSubmit')}</Button>
      </form>
      <div role="status" aria-live="polite" className="min-h-5 text-sm">{feedback}</div>
    </section>
  );
}
