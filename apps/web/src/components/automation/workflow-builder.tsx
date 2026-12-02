'use client';

import { useActionState, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { automationAction, type AutomationState } from '@/lib/actions/automation';
import { addStep, CHANNELS, emptyModel, hasMessageStep, KIND_META, MAX_STEPS, moveStep, removeStep, STEP_KINDS, toDefinition, TRIGGERS, updateStep, type BuilderModel, type StepKind, type Trigger } from '@/lib/automation';

/** Visual builder: pick a trigger, then add, order and edit steps. The definition is serialised to one hidden field; whether it is allowed is decided only by the API. */
export function WorkflowBuilder() {
  const t = useTranslations('loyalty.automationBuilder');
  const [model, setModel] = useState<BuilderModel>(emptyModel);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<StepKind>('delay');
  const [state, action, pending] = useActionState<AutomationState, FormData>(automationAction, {});
  const definition = useMemo(() => JSON.stringify(toDefinition(model)), [model]);
  const setSteps = (steps: BuilderModel['steps']) => setModel((m) => ({ ...m, steps }));

  return (
    <form action={action} className="flex flex-col gap-4" aria-label={t('formLabel')}>
      <input type="hidden" name="intent" value="create" />
      <input type="hidden" name="definition" value={definition} />
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="flex flex-col gap-1">
          <Label htmlFor="wf-name">{t('fields.name')}</Label>
          <Input id="wf-name" name="name" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="wf-trigger">{t('fields.trigger')}</Label>
          <Select id="wf-trigger" value={model.trigger} onChange={(e) => setModel((m) => ({ ...m, trigger: e.target.value as Trigger }))}>
            {TRIGGERS.map((x) => <option key={x} value={x}>{t(`triggers.${x}`)}</option>)}
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="wf-runs">{t('fields.maxRuns')}</Label>
          <Input id="wf-runs" inputMode="numeric" value={model.maxRunsPerCustomer} onChange={(e) => setModel((m) => ({ ...m, maxRunsPerCustomer: e.target.value }))} />
        </div>
      </div>

      <ol className="flex flex-col gap-2" aria-label={t('stepsLabel')}>
        {model.steps.map((s, i) => {
          const meta = KIND_META[s.kind];
          return (
            <li key={s.id} className="flex flex-wrap items-end gap-2 rounded-md border p-3">
              <span className="w-6 text-sm text-neutral-500">{i + 1}</span>
              <span className="min-w-32 text-sm font-medium">{t(`kinds.${s.kind}`)}</span>
              <div className="flex flex-col gap-1">
                <Label htmlFor={`p-${s.id}`}>{t(`params.${s.kind}`)}</Label>
                {meta.param === 'channel' ? (
                  <Select id={`p-${s.id}`} value={s.param} onChange={(e) => setSteps(updateStep(model.steps, s.id, { param: e.target.value }))}>
                    {CHANNELS.map((c) => <option key={c} value={c}>{t(`channels.${c}`)}</option>)}
                  </Select>
                ) : (
                  <Input id={`p-${s.id}`} inputMode={meta.param === 'text' ? 'text' : 'decimal'} value={s.param} onChange={(e) => setSteps(updateStep(model.steps, s.id, { param: e.target.value }))} />
                )}
              </div>
              {meta.param2 ? (
                <div className="flex flex-col gap-1">
                  <Label htmlFor={`q-${s.id}`}>{t('params.templateId')}</Label>
                  <Input id={`q-${s.id}`} value={s.param2} onChange={(e) => setSteps(updateStep(model.steps, s.id, { param2: e.target.value }))} />
                </div>
              ) : null}
              <div className="ms-auto flex gap-1">
                <Button type="button" variant="outline" aria-label={t('moveUp')} disabled={i === 0} onClick={() => setSteps(moveStep(model.steps, s.id, -1))}>↑</Button>
                <Button type="button" variant="outline" aria-label={t('moveDown')} disabled={i === model.steps.length - 1} onClick={() => setSteps(moveStep(model.steps, s.id, 1))}>↓</Button>
                <Button type="button" variant="outline" aria-label={t('remove')} onClick={() => setSteps(removeStep(model.steps, s.id))}>✕</Button>
              </div>
            </li>
          );
        })}
      </ol>

      <div className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1">
          <Label htmlFor="wf-kind">{t('addStep')}</Label>
          <Select id="wf-kind" value={kind} onChange={(e) => setKind(e.target.value as StepKind)}>
            {STEP_KINDS.map((k) => <option key={k} value={k}>{t(`groups.${KIND_META[k].group}`)}: {t(`kinds.${k}`)}</option>)}
          </Select>
        </div>
        <Button type="button" variant="outline" disabled={model.steps.length >= MAX_STEPS} onClick={() => setSteps(addStep(model.steps, kind))}>{t('add')}</Button>
        <p className="text-xs text-neutral-500">{t('stepCount', { count: model.steps.length, max: MAX_STEPS })}</p>
      </div>

      {hasMessageStep(model) ? <p role="note" className="rounded-md border p-3 text-sm">{t('messagesNotSent')}</p> : null}
      <Button type="submit" disabled={pending}>{t('saveDraft')}</Button>
      {state.done === 'created' ? <p role="status" className="text-sm text-green-700">{t('created')}</p> : null}
      {state.errorCode ? (
        <p role="alert" className="text-sm text-red-700">
          {t(`errors.${state.errorCode}`)}
          {(state.errorCode === 'INVALID' || state.errorCode === 'LOOP') && state.detail ? ` ${state.detail}` : ''}
        </p>
      ) : null}
    </form>
  );
}
