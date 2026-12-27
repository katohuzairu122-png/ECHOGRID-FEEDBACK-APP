'use client';

import { startTransition, useActionState, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { defaultProgrammeName, estimateStarterCosts, STARTER_COST_ACCEPTANCE_WORDING, STARTER_DEFAULTS, STARTER_PALETTES, starterIdentitySchema, validateProgramConfig, type StarterIdentity, type StarterStep } from '@echo-grid-feedback/shared-types';
import { starterLoyaltyAction, type StarterFormState } from '@/lib/actions/starter-loyalty';
import { uploadCardAssetAction, type CardAssetState } from '@/lib/actions/card-assets';
import { earningPreview } from '@/lib/loyalty-programmes';
import { Button, Input, Label } from '@/components/ui';
import { GuidedProgress, useGuidedFlow } from '@/components/guided-flow';
import { BrandedProgrammeCard } from './branded-programme-card';

const STEPS = ['earning', 'reward', 'identity', 'costs', 'preview', 'activate'] as const satisfies readonly StarterStep[];
type StepId = (typeof STEPS)[number];

/** An unfinished set-up read from the API (`GET /loyalty/starter/draft`), used to resume at the exact stage with every value kept. */
export interface StarterResume {
  programmeId: string; rewardId: string | null; step: StepId; identity: Partial<StarterIdentity>;
  pointsPerCurrencyUnit: string; pointsPerCheckin: number; reward: { name: string; description: string; pointsCost: number } | null;
}
const initial: StarterFormState = {};

/**
 * TENTASHIP-D12: the guided Starter Loyalty creation flow (earning, reward, estimated costs, preview, accept and activate). Every starter value is an editable
 * starting point. Drafts are saved INACTIVE. The approved cost statement is shown verbatim; activation needs the explicit acceptance and the Owner.
 * Estimates are the merchant's own arithmetic and are labelled as estimates, never as platform charges.
 */
export function StarterLoyaltyFlow({ currency, hasActiveProgramme, initialStep, businessName, resume, brand }: { currency: string; hasActiveProgramme: boolean; initialStep?: StepId; businessName: string; resume?: StarterResume | null; brand?: { primaryColor: string | null; secondaryColor: string | null; accentColor: string | null } | null }) {
  const t = useTranslations('loyalty.starter');
  const tp = useTranslations('loyalty.programmes');
  const tf = useTranslations('loyalty.programmes.form');
  const tb = useTranslations('dashboard.surveys.builder');
  const format = useFormatter();
  const [state, action, pending] = useActionState(starterLoyaltyAction, initial);
  const tg = useTranslations('loyalty.starter.identity');
  const tfam = useTranslations('loyalty.families');
  const [rate, setRate] = useState<string>(resume?.pointsPerCurrencyUnit ?? STARTER_DEFAULTS.pointsPerCurrencyUnit);
  const [checkin, setCheckin] = useState(String(resume?.pointsPerCheckin ?? STARTER_DEFAULTS.pointsPerCheckin));
  const [name, setName] = useState(resume?.reward?.name ?? '');
  const [description, setDescription] = useState(resume?.reward?.description ?? '');
  const [threshold, setThreshold] = useState(String(resume?.reward?.pointsCost ?? STARTER_DEFAULTS.rewardThresholdPoints));
  const [programmeName, setProgrammeName] = useState(resume?.identity.programmeName ?? defaultProgrammeName(businessName, tg('defaultSuffix')));
  // PROF-01 inheritance: a saved programme identity wins; otherwise the business-level colours (when all three are set); otherwise the standard palette.
  const businessColours = brand?.primaryColor && brand.secondaryColor && brand.accentColor ? { backgroundColor: brand.primaryColor, textColor: brand.secondaryColor, accentColor: brand.accentColor } : null;
  const base = businessColours ?? { backgroundColor: STARTER_PALETTES[0].backgroundColor, textColor: STARTER_PALETTES[0].textColor, accentColor: STARTER_PALETTES[0].accentColor };
  const [colours, setColours] = useState({
    backgroundColor: resume?.identity.backgroundColor ?? base.backgroundColor,
    textColor: resume?.identity.textColor ?? base.textColor,
    accentColor: resume?.identity.accentColor ?? base.accentColor,
  });
  const [logoAssetId, setLogoAssetId] = useState(resume?.identity.logoAssetId ?? '');
  const [upload, uploadAction, uploading] = useActionState<CardAssetState, FormData>(uploadCardAssetAction, {});
  const chooseLogo = (file: File | undefined) => {
    if (!file) return;
    const data = new FormData();
    data.set('kind', 'card_logo');
    data.set('file', file);
    startTransition(() => uploadAction(data));
  };
  const uploadedId = upload.asset?.status === 'ready' ? upload.asset.id : '';
  if (uploadedId && uploadedId !== logoAssetId) setLogoAssetId(uploadedId);
  const [cost, setCost] = useState('');
  // Consent belongs to the exact reviewed configuration, never a previous
  // edit or a later asynchronous logo upload.
  const [acceptedFor, setAcceptedFor] = useState<string | null>(null);
  const reviewed = JSON.stringify([rate, checkin, name, description, threshold, cost, programmeName, colours, logoAssetId]);
  const accepted = acceptedFor === reviewed;
  const setAccepted = (value: boolean) => setAcceptedFor(value ? reviewed : null);

  const config = { pointsPerCurrencyUnit: rate.trim(), pointsPerCheckin: Number(checkin) };
  const earningOk = /^\d+$/.test(checkin.trim()) && validateProgramConfig('LP-03', config, { currency }).ok;
  const thresholdNumber = Number(threshold);
  const rewardOk = name.trim().length > 0 && /^\d+$/.test(threshold.trim()) && thresholdNumber > 0;
  const identityOk = starterIdentitySchema.safeParse({ programmeName, ...colours, ...(logoAssetId ? { logoAssetId } : {}) }).success;
  const issues = (id: string) => (id === 'earning' && !earningOk ? 1 : id === 'reward' && !rewardOk ? 1 : id === 'identity' && !identityOk ? 1 : 0);
  const flow = useGuidedFlow({ steps: STEPS, issueCount: issues, lenientSteps: ['costs', 'preview', 'activate'], ...((resume?.step ?? initialStep) ? { initialStepId: (resume?.step ?? initialStep) as StepId } : {}) });
  const show = (id: StepId) => flow.stepId === id;

  const estimate = estimateStarterCosts({ pointsPerCurrencyUnit: rate, rewardThresholdPoints: thresholdNumber, rewardCost: cost.trim() === '' ? undefined : Number(cost) });
  const preview = earningOption(config, currency);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending || uploading || state.saved === 'active') return;
    const form = event.currentTarget;
    // Fields on a hidden step cannot be focused by the browser, so a problem sends the person back to the step that holds it.
    if (!earningOk) { flow.goTo('earning'); return; }
    if (!rewardOk) { flow.goTo('reward'); return; }
    if (!identityOk) { flow.goTo('identity'); return; }
    const data = new FormData(form, (event.nativeEvent as SubmitEvent).submitter);
    if (data.get('intent') === 'activate' && (!flow.isLast || !accepted || hasActiveProgramme)) return;
    startTransition(() => action(data));
  };
  const programmeId = state.programmeId ?? resume?.programmeId ?? '';
  const rewardId = state.rewardId ?? resume?.rewardId ?? '';
  const sampleBalance = Math.round(thresholdNumber * 0.65) || 0;
  const cardLabels = { eyebrow: tg('card.eyebrow'), balance: tg('card.balance'), points: tg('card.points', { count: sampleBalance }), remaining: tg('card.remaining', { count: Math.max(0, thresholdNumber - sampleBalance) }), member: tg('card.member'), poweredBy: tg('card.poweredBy'), sample: tg('card.sample') };
  const card = <BrandedProgrammeCard businessName={businessName} programmeName={programmeName} {...colours} logoAssetId={logoAssetId || undefined} sampleBalance={sampleBalance} threshold={thresholdNumber} labels={cardLabels} />;
  const shareText = estimate.rewardCostPercentOfSpend === null ? null : format.number(estimate.rewardCostPercentOfSpend / 100, { style: 'percent', maximumFractionDigits: 1 });

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-6" aria-labelledby="starter-title" data-testid="starter-form">
      <header>
        <h2 id="starter-title" className="text-lg font-semibold">{t('title')}</h2>
      </header>
      <input type="hidden" name="programmeId" value={programmeId} />
      <input type="hidden" name="rewardId" value={rewardId} />
      <input type="hidden" name="step" value={flow.stepId} />
      <input type="hidden" name="programmeName" value={programmeName} />
      <input type="hidden" name="backgroundColor" value={colours.backgroundColor} />
      <input type="hidden" name="textColor" value={colours.textColor} />
      <input type="hidden" name="accentColor" value={colours.accentColor} />
      <input type="hidden" name="logoAssetId" value={logoAssetId} />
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

      <section hidden={!show('identity')} className="flex flex-col gap-4" aria-label={t('steps.identity')} data-testid="starter-identity">
        <h3 className="text-sm font-semibold">{tg('title')}</h3>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="identityBusiness">{tg('business')}</Label>
          <Input id="identityBusiness" value={businessName} readOnly aria-readonly />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="identityName">{tg('name')}</Label>
          <Input id="identityName" maxLength={40} value={programmeName} onChange={(e) => setProgrammeName(e.target.value)} aria-invalid={flow.showErrors && !identityOk} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="identityLogo">{tg('logo')}</Label>
          <input id="identityLogo" type="file" accept="image/png,image/jpeg,image/webp" className="text-sm" disabled={uploading} onChange={(e) => chooseLogo(e.target.files?.[0])} data-testid="starter-logo-input" />
          <p className="text-xs text-neutral-500">{upload.errorCode ? tg(`logoErrors.${upload.errorCode}`) : uploading ? tg('logoUploading') : logoAssetId ? tg('logoReady') : tg('logoHint')}</p>
          {logoAssetId ? <button type="button" onClick={() => setLogoAssetId('')} className="self-start text-xs underline" data-testid="starter-logo-remove">{tg('logoRestore')}</button> : null}
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-medium">{tg('palette')}</legend>
          <div role="radiogroup" aria-label={tg('palette')} className="flex flex-wrap gap-2">
            {STARTER_PALETTES.map((p) => {
              const selected = colours.backgroundColor === p.backgroundColor && colours.accentColor === p.accentColor;
              return (
                <button key={p.key} type="button" role="radio" aria-checked={selected} aria-label={tg(`colour.${p.key}`)} onClick={() => setColours({ backgroundColor: p.backgroundColor, textColor: p.textColor, accentColor: p.accentColor })} data-testid={`starter-palette-${p.key}`}
                  style={{ backgroundColor: p.backgroundColor }} className={`size-11 rounded-full border-2 ${selected ? 'border-neutral-900 ring-2 ring-offset-2' : 'border-transparent'}`} />
              );
            })}
          </div>
          {businessColours ? <button type="button" onClick={() => setColours(businessColours)} className="self-start rounded-lg border px-3 py-2 text-sm font-medium" data-testid="starter-use-business-colours">{tg('brand.use')}</button> : null}
          <div className="grid gap-3 sm:grid-cols-3">
            {(['backgroundColor', 'textColor', 'accentColor'] as const).map((key) => (
              <div key={key} className="flex flex-col gap-1">
                <Label htmlFor={`custom-${key}`}>{tg(`custom.${key}`)}</Label>
                <input id={`custom-${key}`} type="color" value={colours[key]} onChange={(e) => setColours((c) => ({ ...c, [key]: e.target.value }))} className="h-11 w-full rounded border" />
              </div>
            ))}
          </div>
          {!identityOk ? <p role="alert" className="text-sm text-danger" data-testid="starter-identity-error">{tg('contrast')}</p> : null}
        </fieldset>
        <div data-testid="starter-identity-preview">{card}</div>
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
        <div className="mt-3" data-testid="starter-final-preview">{card}</div>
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
        {!flow.isFirst ? <Button type="button" variant="outline" onClick={() => { setAccepted(false); flow.back(); }} data-testid="starter-back">{tb('back')}</Button> : null}
        {!flow.isLast ? <Button type="button" onClick={() => { flow.next(); }} data-testid="starter-next">{tb('next')}</Button> : null}
        <Button type="submit" name="intent" value="draft" variant="outline" disabled={pending || uploading || state.saved === 'active'} data-testid="starter-save-draft">{tfam('customize.later')}</Button>
        {flow.isLast && !hasActiveProgramme ? <Button type="submit" name="intent" value="activate" disabled={pending || uploading || !accepted || state.saved === 'active'} data-testid="starter-activate">{pending ? tp('actions.working') : tp('actions.activate')}</Button> : null}
      </div>
    </form>
  );
}

function earningOption(config: Record<string, unknown>, currency: string) {
  if (!validateProgramConfig('LP-03', config, { currency }).ok) return null;
  const result = earningPreview('LP-03', config, currency);
  return result.kind === 'table' ? result.rows : null;
}
