'use client';

import { useActionState, useEffect, useState, useTransition } from 'react';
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
  // Controlled on purpose: React resets uncontrolled fields after a form action completes, which would erase what the person typed when a save fails.
  const [country, setCountry] = useState(preferences.countryCode ?? '');
  const [city, setCity] = useState(preferences.city ?? '');
  const [region, setRegion] = useState(preferences.region ?? '');
  const [interests, setInterests] = useState<string[]>(preferences.interestCategoryIds);
  // A completed action resets the DOM form, which can un-tick a controlled checkbox without React noticing; remounting the fields re-applies the state.
  const [epoch, setEpoch] = useState(0);
  useEffect(() => { if (state !== INITIAL) setEpoch((n) => n + 1); }, [state]);
  const status = cleared.ok ?? state.ok;
  const error = cleared.error ?? state.error;
  return (
    <form action={action} className="grid min-w-0 gap-4" aria-describedby="discover-prefs-note">
      <p id="discover-prefs-note" className="text-sm text-neutral-700">{t('note')}</p>
      <div className="grid min-w-0 gap-1.5">
        <Label htmlFor="discover-country">{t('country')}</Label>
        <Select id="discover-country" name="countryCode" value={country} onChange={(e) => setCountry(e.target.value)}>
          <option value="">{t('none')}</option>
          {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
        </Select>
      </div>
      <div className="grid min-w-0 gap-4 sm:grid-cols-2">
        <div className="grid min-w-0 gap-1.5">
          <Label htmlFor="discover-city">{t('city')}</Label>
          <Input id="discover-city" name="city" maxLength={80} value={city} onChange={(e) => setCity(e.target.value)} autoComplete="off" />
        </div>
        <div className="grid min-w-0 gap-1.5">
          <Label htmlFor="discover-region">{t('region')}</Label>
          <Input id="discover-region" name="region" maxLength={80} value={region} onChange={(e) => setRegion(e.target.value)} autoComplete="off" />
        </div>
      </div>
      <fieldset key={epoch} className="grid min-w-0 gap-2">
        <legend className="text-sm font-medium text-neutral-800">{t('interests')}</legend>
        <p className="text-sm text-neutral-700">{t('interestsHint')}</p>
        <div className="grid min-w-0 gap-2 sm:grid-cols-2">
          {categories.map((c) => (
            <label key={c.id} className="flex min-w-0 items-center gap-2 text-sm text-neutral-900">
              <input type="checkbox" name="interest" value={c.id} checked={interests.includes(c.id)} onChange={(e) => setInterests((cur) => (e.target.checked ? [...cur, c.id] : cur.filter((x) => x !== c.id)))} className="size-4 shrink-0" />
              <span className="min-w-0 break-words">{c.name}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending || clearing}>{t('save')}</Button>
        <Button type="button" variant="outline" disabled={pending || clearing}
          onClick={() => startClear(() => { setCountry(''); setCity(''); setRegion(''); setInterests([]); setCleared(); router.refresh(); })}>{t('clear')}</Button>
      </div>
      <p role="status" aria-live="polite" className="min-h-5 text-sm text-neutral-800">
        {status === 'saved' ? t('saved') : status === 'cleared' ? t('cleared') : null}
      </p>
      {error ? <p role="alert" className="text-sm text-danger">{t(error === 'invalid' ? 'invalid' : 'unavailable')}</p> : null}
    </form>
  );
}
