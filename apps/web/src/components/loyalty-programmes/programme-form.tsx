'use client';

import { startTransition, useActionState, useEffect, type FormEvent } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import type { LoyaltyProgramType } from '@echo-grid-feedback/shared-types';
import { programmeAction, type ProgrammeFormState } from '@/lib/actions/loyalty-programmes';
import { Button } from '@/components/ui';
import { GuidedProgress, useGuidedFlow } from '@/components/guided-flow';
import { Lp01Fields, Lp02Fields, Lp03Fields, Lp04Fields, Lp05Fields, Lp06Fields, Lp07Fields, type PrizeReward } from './programme-fields';

const initial: ProgrammeFormState = {};

const GUIDED_STEPS = ['configure', 'preview', 'activate'] as const;

const FIELDS = { 'LP-01': Lp01Fields, 'LP-02': Lp02Fields, 'LP-03': Lp03Fields, 'LP-04': Lp04Fields, 'LP-05': Lp05Fields, 'LP-06': Lp06Fields, 'LP-07': Lp07Fields } as const;

export interface ProgrammeFormProps {
  type: LoyaltyProgramType;
  programmeId?: string | undefined;
  config: Record<string, unknown>;
  rewards: PrizeReward[];
  currency: string;
  /** True inside the registration step: a successful activation continues into the dashboard. */
  setup?: boolean | undefined;
  /** Name of the programme that will stop earning when this one is activated (the switch warning), if any. */
  replaces?: string | undefined;
  /** Guide creates a validated draft before explicit activation on a later step. */
  guidanceBusinessId?: string | undefined;
  onDraftSaved?: (() => void) | undefined;
  /** Opens on this step (a static rendering of one step for the visual fixtures). Defaults to the first. */
  initialStep?: (typeof GUIDED_STEPS)[number] | undefined;
}

/**
 * The configuration screen of ONE programme type: its own fields, a server-side preview of the customer's earning experience, "Save draft", and
 * an explicit, confirmed activation. Nothing is activated without the confirmation box, and activation is Owner-only on the API.
 */
export function ProgrammeForm({ type, programmeId, config, rewards, currency, setup, replaces, guidanceBusinessId, onDraftSaved, initialStep }: ProgrammeFormProps) {
  const [state, action, pending] = useActionState(programmeAction, initial);
  const t = useTranslations('loyalty.programmes');
  useEffect(() => { if (guidanceBusinessId && state.saved === 'draft') onDraftSaved?.(); }, [guidanceBusinessId, state.saved, onDraftSaved]);
  const format = useFormatter();
  const tb = useTranslations('dashboard.surveys.builder');
  // GUIDED-UX-01F: three steps (configure, preview, activate) when this form can activate. The guide's own flow only saves a draft, so it keeps one page.
  const guided = !guidanceBusinessId;
  const hasPreview = Boolean(state.preview);
  const flow = useGuidedFlow({ steps: guided ? GUIDED_STEPS : ['configure'], issueCount: (id) => (id === 'preview' && !hasPreview ? 1 : 0), lenientSteps: ['configure', 'activate'], ...(initialStep ? { initialStepId: initialStep } : {}) });
  // A form `action` makes React reset every field after the server answers, which wiped the typed settings after Preview. Dispatch the same action from onSubmit instead (no reset), carrying the submitter's intent.
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    // The browser cannot focus a required field on a hidden step, so it would block the save silently. Validate here and return to the first step.
    if (!form.checkValidity()) { flow.goTo('configure'); requestAnimationFrame(() => form.reportValidity()); return; }
    const data = new FormData(form, (event.nativeEvent as SubmitEvent).submitter);
    startTransition(() => action(data));
  };
  const show = (id: (typeof GUIDED_STEPS)[number]) => !guided || flow.stepId === id;
  const Fields = FIELDS[type as keyof typeof FIELDS];
  if (!Fields) return <p role="status">{t('cards.reason.IN_DEVELOPMENT')}</p>;

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-6" aria-labelledby="programme-form-title">
      <input type="hidden" name="type" value={type} />
      <input type="hidden" name="programmeId" value={programmeId ?? state.programmeId ?? ''} />
      {guidanceBusinessId ? <input type="hidden" name="guidanceBusinessId" value={guidanceBusinessId} /> : null}
      {setup ? <input type="hidden" name="setup" value="yes" /> : null}
      <h2 id="programme-form-title" className="text-lg font-semibold">{t(`types.${type}.name`)}</h2>
      <p className="text-sm text-neutral-600">{t(`types.${type}.summary`)}</p>

      {guided ? (
        <GuidedProgress steps={GUIDED_STEPS.map((id) => ({ id, label: id === 'configure' ? t('configure.title') : id === 'preview' ? t('preview.title') : t('activation.title') }))} currentId={flow.stepId} label={tb('stepsLabel')} statusText={`${flow.index + 1}/${flow.count}`} completed={flow.completed} />
      ) : null}

      <div hidden={!show('configure')} className="flex flex-col gap-6"><Fields config={config} rewards={rewards} currency={currency} /></div>

      {state.errorCode ? (
        <div role="alert" className="rounded-lg border border-danger/40 bg-danger/5 p-3 text-sm text-danger">
          <p className="font-medium">{t(`errors.${state.errorCode}`)}</p>
          {state.issues && state.issues.length > 0 ? (
            <ul className="mt-1 list-disc ps-5">
              {state.issues.map((issue, i) => (
                <li key={`${issue.path}-${i}`}>
                  <span className="font-mono text-xs">{issue.path}</span>: {t.has(`issues.${issue.code}`) ? t(`issues.${issue.code}`) : t('issues.generic')}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {guided && flow.stepId === 'preview' && !state.preview ? (
        <p role="status" className="text-sm text-neutral-600">{t('preview.title')}: {t('actions.preview')}</p>
      ) : null}
      {state.preview ? (
        <section aria-labelledby="preview-title" hidden={!show('preview')} className="rounded-lg border bg-neutral-50 p-4">
          <h3 id="preview-title" className="text-sm font-semibold">{t('preview.title')}</h3>
          {state.preview.kind === 'table' ? (
            <table className="mt-2 w-full text-sm">
              <thead>
                <tr className="text-start text-neutral-500">
                  <th className="text-start font-medium">{t('preview.purchase')}</th>
                  <th className="text-start font-medium">{t('preview.earns')}</th>
                </tr>
              </thead>
              <tbody>
                {state.preview.rows.map((row) => (
                  <tr key={row.amount}>
                    <td>{format.number(Number(row.amount), { style: 'currency', currency })}</td>
                    <td>{row.qualifying ? t('preview.points', { count: row.points }) : t('preview.notQualifying')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <ul className="mt-2 list-disc ps-5 text-sm">
              {state.preview.lines.map((line, i) => (
                <li key={`${line.key}-${i}`}>{t(`preview.lines.${line.key}`, line.values)}</li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-xs text-neutral-500">{t('preview.note')}</p>
        </section>
      ) : null}

      {state.saved ? (
        <p role="status" className="rounded-lg border border-success/40 bg-success/5 p-3 text-sm text-success">{t(`saved.${state.saved}`)}</p>
      ) : null}

      {!guidanceBusinessId && <fieldset hidden={!show('activate')} className="rounded-lg border p-4">
        <legend className="px-1 text-sm font-semibold">{t('activation.title')}</legend>
        <ul className="list-disc ps-5 text-sm text-neutral-700">
          <li>{t('activation.keeps')}</li>
          <li>{t('activation.changes')}</li>
          <li>{t('activation.consent')}</li>
          {replaces ? <li className="font-medium">{t('activation.replaces', { name: replaces })}</li> : null}
        </ul>
        <label className="mt-3 flex items-start gap-2 text-sm">
          <input type="checkbox" name="confirm" value="yes" className="mt-1" />
          <span>{t('activation.confirm')}</span>
        </label>
        <p className="mt-1 text-xs text-neutral-500">{t('activation.ownerOnly')}</p>
      </fieldset>}

      <div className="flex flex-wrap gap-3">
        {guided && !flow.isFirst ? <Button type="button" variant="outline" onClick={flow.back} data-testid="programme-back">{tb('back')}</Button> : null}
        {guided && !flow.isLast ? <Button type="button" onClick={() => { flow.next(); }} data-testid="programme-next">{tb('next')}</Button> : null}
        {show('configure') || show('preview') ? <Button type="submit" name="intent" value="preview" variant="outline" disabled={pending}>{t('actions.preview')}</Button> : null}
        <Button type="submit" name="intent" value="draft" variant="outline" disabled={pending}>{t('actions.saveDraft')}</Button>
        {!guidanceBusinessId && show('activate') && <Button type="submit" name="intent" value="activate" disabled={pending}>{pending ? t('actions.working') : t('actions.activate')}</Button>}
      </div>
    </form>
  );
}
