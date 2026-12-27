'use client';

import { startTransition, useActionState, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { estimateStarterCosts, STARTER_COST_ACCEPTANCE_WORDING, STARTER_DEFAULTS, validateProgramConfig } from '@echo-grid-feedback/shared-types';
import { starterLoyaltyAction, type StarterFormState } from '@/lib/actions/starter-loyalty';
import { earningPreview } from '@/lib/loyalty-programmes';
import { Button, Input, Label } from '@/components/ui';
import { GuidedProgress, useGuidedFlow } from '@/components/guided-flow';

const STEPS = ['earning', 'reward', 'costs', 'preview', 'activate'] as const;
type StepId = (typeof STEPS)[number];
const initial: StarterFormState = {};

/**
 * TENTASHIP-D12: the guided Starter Loyalty creation flow (earning, reward, estimated costs, preview, accept and activate). Every starter value is an editable
 * starting point. Drafts are saved INACTIVE. The approved cost statement is shown verbatim; activation needs the explicit acceptance and the Owner.
 * Estimates are the merchant's own arithmetic and are labelled as estimates, never as platform charges.
 */
export function StarterLoyaltyFlow({ currency, hasActiveProgramme, initialStep }: { currency: string; hasActiveProgramme: boolean; initialStep?: StepId }) {
  const t = useTranslations('loyalty.starter');
  const tp = useTranslations('loyalty.programmes');
  const tf = useTranslations('loyalty.programmes.form');
  const tb = useTranslations('dashboard.surveys.builder');
  const format = useFormatter();
  const [state, action, pending] = useActionState(starterLoyaltyAction, initial);
  const [rate, setRate] = useState<string>(STARTER_DEFAULTS.pointsPerCurrencyUnit);
  const [checkin, setCheckin] = useState(String(STARTER_DEFAULTS.pointsPerCheckin));
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [threshold, setThreshold] = useState(String(STARTER_DEFAULTS.rewardThresholdPoints));
  const [cost, setCost] = useState('');
  const [accepted, setAccepted] = useState(false);

  const config = { pointsPerCurrencyUnit: rate.trim(), pointsPerCheckin: Number(checkin) };
  const earningOk = /^\d+$/.test(checkin.trim()) && validateProgramConfig('LP-03', config, { currency }).ok;
  const thresholdNumber = Number(threshold);
  const rewardOk = name.trim().length > 0 && /^\d+$/.test(threshold.trim()) && thresholdNumber > 0;
  const issues = (id: string) => (id === 'earning' && !earningOk ? 1 : id === 'reward' && !rewardOk ? 1 : 0);
  const flow = useGuidedFlow({ steps: STEPS, issueCount: issues, lenientSteps: ['costs', 'preview', 'activate'], ...(initialStep ? { initialStepId: initialStep } : {}) });
  const show = (id: StepId) => flow.stepId === id;

  const estimate = estimateStarterCosts({ pointsPerCurrencyUnit: rate, rewardThresholdPoints: thresholdNumber, rewardCost: cost.trim() === '' ? undefined : Number(cost) });
  const preview = earningOption(config, currency);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    // Fields on a hidden step cannot be focused by the browser, so a problem sends the person back to the step that holds it.
    if (!earningOk) { flow.goTo('earning'); return; }
    if (!rewardOk) { flow.goTo('reward'); return; }
    const data = new FormData(form, (event.nativeEvent as SubmitEvent).submitter);
    startTransition(() => action(data));
  };
  const programmeId = state.programmeId ?? '';
  const rewardId = state.rewardId ?? '';
  const shareText = estimate.rewardCostPercentOfSpend === null ? null : format.number(estimate.rewardCostPercentOfSpend / 100, { style: 'percent', maximumFractionDigits: 1 });

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-6" aria-labelledby="starter-title" data-testid="starter-form">
      <header>
        <h2 id="starter-title" className="text-lg font-semibold">{t('title')}</h2>
      </header>
      <input type="hidden" name="programmeId" value={programmeId} />
      <input type="hidden" name="rewardId" value={rewardId} />
      <GuidedProgress steps={STEPS.map((id) => ({ id, label: t(`steps.${id}`) }))} currentId={flow.stepId} label={tb('stepsLabel')} statusText={`${flow.index + 1}/${flow.count}`} completed={flow.completed} />

      <section hidden={!show('earning')} className="flex flex-col gap-4" aria-label={t('steps.earning')}>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="pointsPerCurrencyUnit">{tf('pointsPerUnit', { currency })}</Label>
            <Input id="pointsPerCurrencyUnit" name="pointsPerCurrencyUnit" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} aria-invalid={flow.showErrors && !earningOk} />
            <p className="text-xs text-neutral-500">{tf('pointsPerUnitHint')}</p>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="pointsPerCheckin">{tf('pointsPerCheckin')}</Label>
            <Input id="pointsPerCheckin" name="pointsPerCheckin" inputMode="numeric" value={checkin} onChange={(e) => setCheckin(e.target.value)} aria-invalid={flow.showErrors && !earningOk} />
            <p className="text-xs text-neutral-500">{tf('pointsPerCheckinHint')}</p>
          </div>
        </div>
        {flow.showErrors && !earningOk ? <p role="alert" className="text-sm text-danger">{tp('errors.INVALID')}</p> : null}
      </section>

      <section hidden={!show('reward')} className="flex flex-col gap-4" aria-label={t('steps.reward')}>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="rewardName">{t('rewardName')}</Label>
          <Input id="rewardName" name="rewardName" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} aria-invalid={flow.showErrors && !rewardOk} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="rewardDescription">{t('rewardDescription')}</Label>
          <Input id="rewardDescription" name="rewardDescription" maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="rewardThreshold">{t('rewardThreshold')}</Label>
            <Input id="rewardThreshold" name="rewardThreshold" inputMode="numeric" value={threshold} onChange={(e) => setThreshold(e.target.value)} aria-invalid={flow.showErrors && !rewardOk} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="estimatedRewardCost">{t('rewardCost', { currency })}</Label>
            <Input id="estimatedRewardCost" name="estimatedRewardCost" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} />
          </div>
        </div>
        {flow.showErrors && !rewardOk ? <p role="alert" className="text-sm text-danger">{tp('errors.INVALID')}</p> : null}
      </section>

      <section hidden={!show('costs')} aria-labelledby="starter-costs-title" className="flex flex-col gap-3 rounded-lg border bg-neutral-50 p-4">
        <h3 id="starter-costs-title" className="text-sm font-semibold">{t('costsTitle')}</h3>
        <p className="text-xs font-medium text-neutral-700" data-testid="starter-estimate-note">{t('estimateNote')}</p>
        <ul className="list-disc ps-5 text-sm">
          {estimate.spendToEarnReward !== null ? <li>{t('spendLine', { amount: format.number(estimate.spendToEarnReward, { style: 'currency', currency }) })}</li> : null}
          {estimate.rewardCost !== null && shareText !== null
            ? <li>{t('costLine', { cost: format.number(estimate.rewardCost, { style: 'currency', currency }), share: shareText })}</li>
            : null}
        </ul>
        <h4 className="text-sm font-semibold">{t('obligationsTitle')}</h4>
        <ul className="list-disc ps-5 text-sm text-neutral-700">
          <li>{t('obligationFunded')}</li>
          <li>{t('obligationNoCash')}</li>
          <li>{t('obligationOwnBusiness')}</li>
        </ul>
      </section>

      <section hidden={!show('preview')} aria-labelledby="starter-preview-title" className="rounded-lg border bg-neutral-50 p-4">
        <h3 id="starter-preview-title" className="text-sm font-semibold">{tp('preview.title')}</h3>
        {preview ? (
          <table className="mt-2 w-full text-sm">
            <thead><tr className="text-start text-neutral-500"><th className="text-start font-medium">{tp('preview.purchase')}</th><th className="text-start font-medium">{tp('preview.earns')}</th></tr></thead>
            <tbody>
              {preview.map((row) => (
                <tr key={row.amount}>
                  <td>{format.number(Number(row.amount), { style: 'currency', currency })}</td>
                  <td>{row.qualifying ? tp('preview.points', { count: row.points }) : tp('preview.notQualifying')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
        <p className="mt-2 text-sm">{t('previewReward', { name: name.trim(), points: format.number(thresholdNumber) })}</p>
        <p className="mt-2 text-xs text-neutral-500">{tp('preview.note')}</p>
      </section>

      <fieldset hidden={!show('activate')} className="flex flex-col gap-3 rounded-lg border p-4">
        <legend className="px-1 text-sm font-semibold">{t('costsTitle')}</legend>
        <blockquote className="border-s-4 border-neutral-300 ps-3 text-sm text-neutral-900" data-testid="starter-statement" lang="en" dir="ltr">{STARTER_COST_ACCEPTANCE_WORDING}</blockquote>
        {hasActiveProgramme ? <p role="status" className="text-sm text-neutral-700">{t('activeExists')}</p> : (
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="accept" value="yes" className="mt-1" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} data-testid="starter-accept" />
            <span>{t('accept')}</span>
          </label>
        )}
      </fieldset>

      {state.errorCode ? (
        <p role="alert" className="rounded-lg border border-danger/40 bg-danger/5 p-3 text-sm text-danger">
          {tp(`errors.${state.errorCode === 'ACCEPTANCE_REQUIRED' ? 'CONFIRM_REQUIRED' : state.errorCode === 'ALREADY_ACTIVE' ? 'NOT_ALLOWED' : state.errorCode}`)}
        </p>
      ) : null}
      {state.saved ? (
        <p role="status" className="rounded-lg border border-success/40 bg-success/5 p-3 text-sm text-success">
          {state.saved === 'active' ? tp('saved.activated') : tp('saved.draft')}{' '}
          {state.saved === 'active' ? <Link href="/dashboard/loyalty/programme" className="font-medium underline">{tp('title')}</Link> : null}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-3">
        {!flow.isFirst ? <Button type="button" variant="outline" onClick={flow.back} data-testid="starter-back">{tb('back')}</Button> : null}
        {!flow.isLast ? <Button type="button" onClick={() => { flow.next(); }} data-testid="starter-next">{tb('next')}</Button> : null}
        <Button type="submit" name="intent" value="draft" variant="outline" disabled={pending} data-testid="starter-save-draft">{tp('actions.saveDraft')}</Button>
        {flow.isLast && !hasActiveProgramme ? <Button type="submit" name="intent" value="activate" disabled={pending || !accepted} data-testid="starter-activate">{pending ? tp('actions.working') : tp('actions.activate')}</Button> : null}
      </div>
    </form>
  );
}

function earningOption(config: Record<string, unknown>, currency: string) {
  if (!validateProgramConfig('LP-03', config, { currency }).ok) return null;
  const result = earningPreview('LP-03', config, currency);
  return result.kind === 'table' ? result.rows : null;
}
