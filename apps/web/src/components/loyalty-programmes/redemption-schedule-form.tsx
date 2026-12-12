'use client';
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { ProgrammeRedemptionScheduleView, RedemptionAvailability, RedemptionSchedule, RedemptionScheduleScope, RedemptionWindow } from '@echo-grid-feedback/shared-types';
import { editRedemptionSchedule, loadRedemptionSchedule } from '@/lib/actions/redemption-schedule';
import { RedemptionScheduleNotice } from './redemption-schedule-notice';

const blank = (): RedemptionWindow => ({ opens: '16:00', closes: '22:00', recurrence: { kind: 'weekly', weekdays: [5] } });
const weekdays = [0, 1, 2, 3, 4, 5, 6];

type Option = { id: string; name: string };
export function RedemptionScheduleForm({ programmeId, initial, initialScope, branches, rewards }: {
  programmeId: string; initial: ProgrammeRedemptionScheduleView; initialScope: RedemptionScheduleScope;
  branches: Option[]; rewards: Option[];
}) {
  const t = useTranslations('loyalty.redemptionSchedule');
  const [mode, setMode] = useState(initial.schedule.mode);
  const [timeZone, setTimeZone] = useState(initial.schedule.mode === 'scheduled' ? initial.schedule.timeZone : 'UTC');
  const [windows, setWindows] = useState(initial.schedule.mode === 'scheduled' ? initial.schedule.windows : [blank()]);
  const [preview, setPreview] = useState<RedemptionAvailability | null>(initial.availability);
  const [scope, setScope] = useState(initialScope);
  const [source, setSource] = useState(initial.source);
  const [overridden, setOverridden] = useState(initial.overridden);
  const apply = (view: ProgrammeRedemptionScheduleView) => {
    setMode(view.schedule.mode);
    if (view.schedule.mode === 'scheduled') { setTimeZone(view.schedule.timeZone); setWindows(view.schedule.windows); }
    setPreview(view.availability);
    setSource(view.source);
    setOverridden(view.overridden);
  };
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<'previewReady' | 'saved' | 'saveFailed' | null>(null);
  const edit = (next: RedemptionWindow[]) => { setWindows(next); setPreview(null); setStatus(null); };
  const update = (i: number, values: Partial<RedemptionWindow>) => edit(windows.map((w, index) => index === i ? { ...w, ...values } : w));
  const submit = async (form: HTMLFormElement, previewOnly: boolean) => {
    if (!form.reportValidity() || pending) return;
    const schedule: RedemptionSchedule = mode === 'scheduled' ? { mode, timeZone, windows } : { mode: 'anytime' };
    setPending(true);
    try {
      const response = await editRedemptionSchedule(programmeId, schedule, previewOnly, scope);
      if ('availability' in response && response.availability) {
        if ('saved' in response && response.saved) apply(response.saved);
        else setPreview(response.availability);
        setStatus(previewOnly ? 'previewReady' : 'saved');
      } else setStatus('saveFailed');
    } catch { setStatus('saveFailed'); } finally { setPending(false); }
  };
  const changeScope = async (target: RedemptionScheduleScope) => {
    setPending(true);
    setStatus(null);
    try {
      const current = await loadRedemptionSchedule(programmeId, target);
      if (current) { setScope(target); apply(current); } else setStatus('saveFailed');
    } catch { setStatus('saveFailed'); } finally { setPending(false); }
  };
  const inherit = async () => {
    setPending(true);
    try {
      const response = await editRedemptionSchedule(programmeId, null, false, scope);
      if ('saved' in response && response.saved) { apply(response.saved); setStatus('saved'); } else setStatus('saveFailed');
    } catch { setStatus('saveFailed'); } finally { setPending(false); }
  };
  return (
    <form id="redemption-schedule" className="flex flex-col gap-4 rounded-xl border p-5" onSubmit={(e) => { e.preventDefault(); void submit(e.currentTarget, false); }}>
      <h2 className="font-semibold">{t('title')}</h2>
      <p className="text-sm">{t('earningContinues')}</p>
      <div className="flex flex-wrap gap-3">
        <label>{t('branchScope')} <select disabled={pending} value={scope.branchId ?? ''} onChange={(e) => void changeScope({ ...scope, branchId: e.target.value || undefined })}>
          <option value="">{t('allBranches')}</option>
          {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select></label>
        <label>{t('rewardScope')} <select disabled={pending} value={scope.rewardId ?? ''} onChange={(e) => void changeScope({ ...scope, rewardId: e.target.value || undefined })}>
          <option value="">{t('allRewards')}</option>
          {rewards.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select></label>
      </div>
      {source ? <p className="text-sm">{t(`source.${source}`)}</p> : null}
      <label>{t('mode')} <select value={mode} disabled={pending} onChange={(e) => { setMode(e.target.value === 'scheduled' ? 'scheduled' : 'anytime'); setPreview(null); setStatus(null); }}>
        <option value="anytime">{t('anytime')}</option><option value="scheduled">{t('scheduled')}</option>
      </select></label>
      {mode === 'scheduled' ? (
        <>
          <label>{t('timeZone')} <input required maxLength={100} value={timeZone} disabled={pending} onChange={(e) => { setTimeZone(e.target.value); setPreview(null); setStatus(null); }} /></label>
          {windows.map((w, i) => (
            <fieldset key={i} disabled={pending} className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2">
              <legend>{t('windowNumber', { number: i + 1 })}</legend>
              <label>{t('frequency')} <select value={w.recurrence.kind} onChange={(e) => update(i, { recurrence:
                e.target.value === 'monthly' ? { kind: 'monthly', day: 1 } : e.target.value === 'weekly' ? { kind: 'weekly', weekdays: [5] } : { kind: 'daily' },
              })}><option value="daily">{t('daily')}</option><option value="weekly">{t('weekly')}</option><option value="monthly">{t('monthly')}</option></select></label>
              <label><input type="checkbox" checked={w.allDay ?? false} onChange={(e) => update(i, { allDay: e.target.checked })} /> {t('allDay')}</label>
              <label>{t('opens')} <input type="time" required disabled={w.allDay} value={w.opens} onChange={(e) => update(i, { opens: e.target.value })} /></label>
              <label>{t('closes')} <input type="time" required disabled={w.allDay} value={w.closes} onChange={(e) => update(i, { closes: e.target.value })} /></label>
              <label>{t('starts')} <input type="date" value={w.startsOn ?? ''} onChange={(e) => update(i, { startsOn: e.target.value || undefined })} /></label>
              <label>{t('ends')} <input type="date" value={w.endsOn ?? ''} onChange={(e) => update(i, { endsOn: e.target.value || undefined })} /></label>
              {w.recurrence.kind === 'weekly' ? <div className="flex flex-wrap gap-2 sm:col-span-2">{weekdays.map((d) => {
                const selected = w.recurrence.kind === 'weekly' ? w.recurrence.weekdays : [];
                return <label key={d}><input type="checkbox" checked={selected.includes(d)} onChange={(e) => update(i, { recurrence: {
                  kind: 'weekly', weekdays: e.target.checked ? [...selected, d] : selected.filter((v) => v !== d),
                } })} /> {t(`weekday${d}`)}</label>;
              })}</div> : null}
              {w.recurrence.kind === 'monthly' ? <label>{t('monthDay')} <input type="number" min="-31" max="31" required value={w.recurrence.day} onChange={(e) => update(i, { recurrence: { kind: 'monthly', day: Number(e.target.value) } })} /></label> : null}
              {windows.length > 1 ? <button className="justify-self-start underline" type="button" onClick={() => edit(windows.filter((_, n) => n !== i))}>{t('removeWindow')}</button> : null}
            </fieldset>
          ))}
          <button className="self-start underline" type="button" disabled={pending || windows.length >= 12} onClick={() => edit([...windows, blank()])}>{t('addWindow')}</button>
        </>
      ) : null}
      {preview ? <RedemptionScheduleNotice availability={preview} /> : null}
      {status ? <p role="status">{t(status)}</p> : null}
      <div className="flex flex-wrap gap-2">
        <button className="rounded border px-3 py-2" type="button" disabled={pending} onClick={(e) => { if (e.currentTarget.form) void submit(e.currentTarget.form, true); }}>{t('preview')}</button>
        <button className="rounded border px-3 py-2" disabled={pending || (mode === 'scheduled' && !preview)} type="submit">{t('save')}</button>
        {overridden ? <button className="rounded border px-3 py-2" type="button" disabled={pending} onClick={() => void inherit()}>{t('inherit')}</button> : null}
      </div>
    </form>
  );
}
