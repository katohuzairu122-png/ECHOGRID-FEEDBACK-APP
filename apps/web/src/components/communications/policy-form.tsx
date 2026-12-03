'use client';

import { useActionState } from 'react';
import { useTranslations } from 'next-intl';
import { communicationAction, type CommunicationActionState } from '@/lib/actions/communications';
import { CAMPAIGN_CHANNELS, type PolicyDto } from '@/lib/communications';

/** Frequency limit and enabled channels. There are no defaults: until a policy is saved, marketing delivery is refused. */
export function PolicyForm({ policy }: { policy: PolicyDto | null }) {
  const t = useTranslations('loyalty.communicationsCentre.policy');
  const tc = useTranslations('loyalty.communicationsCentre');
  const [state, action, pending] = useActionState<CommunicationActionState, FormData>(communicationAction, {});
  const input = 'h-9 w-full rounded-md border px-2 text-sm';
  return (
    <form action={action} className="flex flex-col gap-3 rounded-lg border p-4" data-testid="policy-form">
      <input type="hidden" name="intent" value="policy" />
      <h2 className="font-semibold">{t('title')}</h2>
      <p className="text-xs text-neutral-600">{policy ? t('current') : t('none')}</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">{t('max')}<input type="number" name="frequencyMax" min={1} max={50} defaultValue={policy?.frequencyMax ?? ''} required className={input} /></label>
        <label className="flex flex-col gap-1 text-sm">{t('window')}<input type="number" name="frequencyWindowHours" min={1} max={720} defaultValue={policy?.frequencyWindowHours ?? ''} required className={input} /></label>
      </div>
      <fieldset className="flex flex-wrap gap-4 text-sm"><legend className="text-sm">{t('channels')}</legend>
        {CAMPAIGN_CHANNELS.map((c) => <label key={c} className="flex items-center gap-1"><input type="checkbox" name="enabledChannels" value={c} defaultChecked={policy?.enabledChannels.includes(c) ?? false} />{tc(`channel.${c}`)}</label>)}
      </fieldset>
      <div><button type="submit" disabled={pending} className="h-9 rounded-md border px-3 text-sm font-medium disabled:opacity-60">{t('save')}</button></div>
      {state.errorCode ? <p role="alert" className="text-sm text-red-700">{tc(`error.${state.errorCode}`)}</p> : null}
      {state.done === 'policy' ? <p role="status" className="text-sm text-green-700">{t('saved')}</p> : null}
    </form>
  );
}
