'use client';

import { useActionState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Button, Input, Label, Select } from '@/components/ui';
import { clearPreferencesAction, savePreferencesAction, type DiscoveryFormState } from '@/lib/actions/discovery';
import type { DiscoveryCategory, DiscoveryPreferences } from '@/lib/discovery-view';

const INITIAL: DiscoveryFormState = {};

/** Voluntary country, city, region and interests. Everything is optional, nothing is read from the device, and one button removes it all. */
export function PreferencesForm({ preferences, categories, countries }: { preferences: DiscoveryPreferences; categories: DiscoveryCategory[]; countries: { code: string; name: string }[] }) {
  const t = useTranslations('common.discovery.customer.prefs');
  const router = useRouter();
  const [state, action, pending] = useActionState(savePreferencesAction, INITIAL);
  const [clearing, startClear] = useTransition();
  const [cleared, setCleared] = useActionState(async () => clearPreferencesAction(), INITIAL);
  const status = cleared.ok ?? state.ok;
  const error = cleared.error ?? state.error;
  return (
    <form action={action} className="grid min-w-0 gap-4" aria-describedby="discover-prefs-note">
      <p id="discover-prefs-note" className="text-sm text-neutral-700">{t('note')}</p>
      <div className="grid min-w-0 gap-1.5">
        <Label htmlFor="discover-country">{t('country')}</Label>
        <Select id="discover-country" name="countryCode" defaultValue={preferences.countryCode ?? ''}>
          <option value="">{t('none')}</option>
          {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
        </Select>
      </div>
      <div className="grid min-w-0 gap-4 sm:grid-cols-2">
        <div className="grid min-w-0 gap-1.5">
          <Label htmlFor="discover-city">{t('city')}</Label>
          <Input id="discover-city" name="city" maxLength={80} defaultValue={preferences.city ?? ''} autoComplete="off" />
        </div>
        <div className="grid min-w-0 gap-1.5">
          <Label htmlFor="discover-region">{t('region')}</Label>
          <Input id="discover-region" name="region" maxLength={80} defaultValue={preferences.region ?? ''} autoComplete="off" />
        </div>
      </div>
      <fieldset className="grid min-w-0 gap-2">
        <legend className="text-sm font-medium text-neutral-800">{t('interests')}</legend>
        <p className="text-sm text-neutral-700">{t('interestsHint')}</p>
        <div className="grid min-w-0 gap-2 sm:grid-cols-2">
          {categories.map((c) => (
            <label key={c.id} className="flex min-w-0 items-center gap-2 text-sm text-neutral-900">
              <input type="checkbox" name="interest" value={c.id} defaultChecked={preferences.interestCategoryIds.includes(c.id)} className="size-4 shrink-0" />
              <span className="min-w-0 break-words">{c.name}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending || clearing}>{t('save')}</Button>
        <Button type="button" variant="outline" disabled={pending || clearing}
          onClick={() => startClear(() => { setCleared(); router.refresh(); })}>{t('clear')}</Button>
      </div>
      <p role="status" aria-live="polite" className="min-h-5 text-sm text-neutral-800">
        {status === 'saved' ? t('saved') : status === 'cleared' ? t('cleared') : null}
      </p>
      {error ? <p role="alert" className="text-sm text-danger">{t(error === 'invalid' ? 'invalid' : 'unavailable')}</p> : null}
    </form>
  );
}
