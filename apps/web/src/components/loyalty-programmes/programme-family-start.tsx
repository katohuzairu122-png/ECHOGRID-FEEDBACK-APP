'use client';

import { useId, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { LOYALTY_FAMILIES, familyAvailability, type FamilyEntry, type LoyaltyFamily } from '@echo-grid-feedback/shared-types';
import { Button } from '@/components/ui';
import { FamilyIllustration } from './family-illustration';
import { StarterLoyaltyFlow } from './starter-loyalty-flow';

type Stage = 'choose' | 'customize' | 'flow';

function hrefOf(entry: FamilyEntry): string | null {
  return entry.kind === 'module' ? entry.href : entry.kind === 'programme' ? `/dashboard/loyalty/programme?type=${entry.type}` : null;
}

/**
 * D12-MASTER-R01 (M05, M06 stages 1-2): "Choose your programme" (eight illustrated families, Starter Loyalty recommended and preselected) then a SEPARATE
 * "Customize your programme?" window, then the existing five-step Starter flow. Selection never activates anything: availability is derived from the
 * shared registry, gated families are shown disabled with their reason and cannot be selected. Other available families open their existing
 * screens. Nothing is saved until the merchant reaches the flow's own draft/activation controls.
 */
export function ProgrammeFamilyStart({ currency, hasActiveProgramme }: { currency: string; hasActiveProgramme: boolean }) {
  const t = useTranslations('loyalty.families');
  const ts = useTranslations('loyalty.starter');
  const tb = useTranslations('dashboard.surveys.builder');
  const group = useId();
  const [stage, setStage] = useState<Stage>('choose');
  const [initialStep, setInitialStep] = useState<'earning' | 'reward'>('earning');
  const [chosen, setChosen] = useState<LoyaltyFamily>('points');

  if (stage === 'flow') return <StarterLoyaltyFlow currency={currency} hasActiveProgramme={hasActiveProgramme} initialStep={initialStep} />;

  const availability = familyAvailability(chosen);
  const entry = availability.available ? availability.entry : null;

  if (stage === 'customize') {
    return (
      <section aria-labelledby="family-customize-title" className="flex flex-col gap-4 rounded-lg border p-4" data-testid="family-customize">
        <h2 id="family-customize-title" className="text-lg font-semibold">{t('customize.title')}</h2>
        <p className="font-medium text-emerald-800">{ts('title')}</p>
        <p className="text-sm text-neutral-600">{t('customize.intro')}</p>
        <div className="flex flex-col gap-3">
          <Button type="button" onClick={() => { setInitialStep('earning'); setStage('flow'); }} data-testid="family-customize-now">{t('customize.now')}</Button>
          {/* The Starter reward has no default (the merchant must name it), so previewing with defaults lands on the reward step, never past it. */}
          <Button type="button" variant="outline" onClick={() => { setInitialStep('reward'); setStage('flow'); }} data-testid="family-continue-preview">{t('customize.preview')}</Button>
          <Link href="/dashboard/loyalty/programme" className="inline-flex min-h-11 items-center justify-center rounded-lg border px-4 text-sm font-medium" data-testid="family-later">{t('customize.later')}</Link>
        </div>
        <button type="button" onClick={() => setStage('choose')} className="self-start text-sm text-neutral-600 underline" data-testid="family-back">{tb('back')}</button>
      </section>
    );
  }

  return (
    <section aria-labelledby="family-choose-title" className="flex flex-col gap-4" data-testid="family-choose">
      <h2 id="family-choose-title" className="text-lg font-semibold">{t('title')}</h2>
      <div role="radiogroup" aria-labelledby="family-choose-title" className="grid gap-3 sm:grid-cols-2">
        {LOYALTY_FAMILIES.map((family) => {
          const a = familyAvailability(family);
          const selected = chosen === family;
          return (
            <label key={family} className={`flex min-h-11 cursor-pointer flex-col gap-2 rounded-lg border p-3 ${selected ? 'border-emerald-600 bg-emerald-50' : ''} ${a.available ? '' : 'cursor-not-allowed opacity-70'}`}>
              <input type="radio" name={group} value={family} checked={selected} disabled={!a.available} onChange={() => setChosen(family)} className="sr-only" data-testid={`family-${family}`} />
              <span className="flex items-center gap-3">
                <FamilyIllustration family={family} />
                <span className="font-semibold">{t(`name.${family}`)}</span>
              </span>
              <span className="text-sm text-neutral-600">{t(`example.${family}`)}</span>
              {family === 'points' ? <span className="text-xs font-medium text-emerald-800">{ts('title')} · {t('recommended')}</span> : null}
              {!a.available ? <span className="text-xs font-medium text-neutral-600">{t('unavailable')}</span> : null}
            </label>
          );
        })}
      </div>
      {entry && entry.kind !== 'starter' ? (
        <Link href={hrefOf(entry) ?? '/dashboard/loyalty/programme'} className="inline-flex min-h-11 items-center justify-center rounded-lg bg-emerald-700 px-4 text-sm font-medium text-white" data-testid="family-open">{tb('next')}</Link>
      ) : (
        <Button type="button" onClick={() => setStage('customize')} data-testid="family-continue">{tb('next')}</Button>
      )}
    </section>
  );
}
