'use client';

import { useActionState, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button, Input, Label, Textarea } from '@/components/ui';
import { businessPublicProfileAction, type PublicProfileFormState } from '@/lib/actions/business-public-profile';
import {
  PROFILE_LOCALES,
  type PublicProfileContent,
  type PublicProfileLocation,
  type PublicationState,
} from '@/lib/business-public-profile-types';

const initial: PublicProfileFormState = {};
const MAX_LOCATIONS = 10;

type TextRow = { displayName: string; summary: string; description: string };
const emptyLocation = (): PublicProfileLocation => ({ kind: 'place', label: '', countryCode: '', city: '' });

/**
 * A11: the draft editor for the business's public listing. Content is built into one JSON field and sent to the existing BDPN draft route; the API
 * validates every rule (lengths, no links/emails/phone numbers in text, https website, a place needs a city and country). "Send for review" is the
 * explicit opt-in: nothing is public until a reviewer approves it.
 */
export function PublicProfileForm({
  content,
  version,
  canSubmit,
  publicationState,
}: {
  content: PublicProfileContent;
  version: number;
  canSubmit: boolean;
  publicationState: PublicationState;
}) {
  const t = useTranslations('dashboard.publicProfile');
  const [state, formAction, pending] = useActionState(businessPublicProfileAction, initial);
  const [website, setWebsite] = useState(content.websiteUrl ?? '');
  const [rows, setRows] = useState<Record<string, TextRow>>(() =>
    Object.fromEntries(
      PROFILE_LOCALES.map((locale) => {
        const found = content.translations.find((entry) => entry.locale === locale);
        return [locale, { displayName: found?.displayName ?? '', summary: found?.summary ?? '', description: found?.description ?? '' }];
      }),
    ),
  );
  const [locations, setLocations] = useState<PublicProfileLocation[]>(content.locations.length > 0 ? content.locations : [emptyLocation()]);

  const payload = useMemo(() => {
    const translations = PROFILE_LOCALES.filter((locale) => rows[locale]!.displayName.trim() !== '').map((locale) => {
      const row = rows[locale]!;
      return { locale, displayName: row.displayName.trim(), summary: row.summary.trim() || null, description: row.description.trim() || null };
    });
    const cleaned = locations
      .filter((l) => (l.label ?? '').trim() !== '' || (l.city ?? '').trim() !== '')
      .map((l) => ({
        kind: l.kind || 'place',
        label: (l.label ?? '').trim(),
        countryCode: (l.countryCode ?? '').trim().toUpperCase() || null,
        city: (l.city ?? '').trim() || null,
        region: l.region ?? null,
        streetAddress: l.streetAddress ?? null,
      }));
    const body: PublicProfileContent = {
      websiteUrl: website.trim() || null,
      translations,
      locations: cleaned,
      streetAddressOptIn: cleaned.some((l) => l.streetAddress),
    };
    return JSON.stringify(body);
  }, [rows, website, locations]);

  const setRow = (locale: string, patch: Partial<TextRow>) => setRows((current) => ({ ...current, [locale]: { ...current[locale]!, ...patch } }));
  const setLocation = (index: number, patch: Partial<PublicProfileLocation>) =>
    setLocations((current) => current.map((l, i) => (i === index ? { ...l, ...patch } : l)));

  return (
    <form action={formAction} className="flex flex-col gap-6" aria-busy={pending}>
      <input type="hidden" name="content" value={payload} />
      <input type="hidden" name="version" value={version} />

      {PROFILE_LOCALES.map((locale) => (
        <fieldset key={locale} className="flex flex-col gap-3 rounded-lg border border-neutral-200 p-4" lang={locale} dir={locale === 'ar' ? 'rtl' : 'ltr'}>
          <legend className="px-1 text-sm font-semibold text-neutral-800">{t(`locales.${locale}`)}</legend>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`pp-name-${locale}`}>{t('displayName')}</Label>
            <Input id={`pp-name-${locale}`} value={rows[locale]!.displayName} maxLength={80} onChange={(e) => setRow(locale, { displayName: e.target.value })} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`pp-summary-${locale}`}>{t('summary')}</Label>
            <Input id={`pp-summary-${locale}`} value={rows[locale]!.summary} maxLength={160} onChange={(e) => setRow(locale, { summary: e.target.value })} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`pp-desc-${locale}`}>{t('description')}</Label>
            <Textarea id={`pp-desc-${locale}`} rows={4} value={rows[locale]!.description} maxLength={1000} onChange={(e) => setRow(locale, { description: e.target.value })} />
          </div>
        </fieldset>
      ))}

      <div className="flex flex-col gap-1">
        <Label htmlFor="pp-website">{t('website')}</Label>
        <Input id="pp-website" type="url" inputMode="url" placeholder="https://" value={website} onChange={(e) => setWebsite(e.target.value)} />
        <p className="text-xs text-neutral-500">{t('websiteHint')}</p>
      </div>

      <div className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold text-neutral-800">{t('locationsTitle')}</h3>
        <p className="text-xs text-neutral-500">{t('locationsHint')}</p>
        {locations.map((location, index) => (
          <div key={index} className="grid gap-3 rounded-lg border border-neutral-200 p-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1 sm:col-span-2">
              <Label htmlFor={`pp-loc-label-${index}`}>{t('locationLabel')}</Label>
              <Input id={`pp-loc-label-${index}`} value={location.label} maxLength={100} onChange={(e) => setLocation(index, { label: e.target.value })} />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor={`pp-loc-city-${index}`}>{t('city')}</Label>
              <Input id={`pp-loc-city-${index}`} value={location.city ?? ''} maxLength={80} onChange={(e) => setLocation(index, { city: e.target.value })} />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor={`pp-loc-country-${index}`}>{t('country')}</Label>
              <Input id={`pp-loc-country-${index}`} value={location.countryCode ?? ''} maxLength={2} placeholder="GB" autoCapitalize="characters" onChange={(e) => setLocation(index, { countryCode: e.target.value.toUpperCase() })} />
            </div>
            {locations.length > 1 ? (
              <div className="sm:col-span-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setLocations((current) => current.filter((_, i) => i !== index))}>
                  {t('removeLocation')}
                </Button>
              </div>
            ) : null}
          </div>
        ))}
        {locations.length < MAX_LOCATIONS ? (
          <div>
            <Button type="button" variant="outline" size="sm" onClick={() => setLocations((current) => [...current, emptyLocation()])}>
              {t('addLocation')}
            </Button>
          </div>
        ) : null}
      </div>

      <div role="status" aria-live="polite" className="min-h-5 text-sm">
        {state.errorCode ? <span className="text-danger">{t(`errors.${state.errorCode}`)}</span> : null}
        {state.done === 'saved' ? <span className="text-brand-700">{t('savedDraft')}</span> : null}
        {state.done === 'submitted' ? <span className="text-brand-700">{t('submittedForReview')}</span> : null}
      </div>

      <div className="flex flex-wrap gap-3">
        <Button type="submit" name="intent" value="save" variant="outline" disabled={pending}>
          {t('saveDraft')}
        </Button>
        {canSubmit ? (
          <Button type="submit" name="intent" value="saveSubmit" disabled={pending}>
            {publicationState === 'published' ? t('sendUpdateForReview') : t('sendForReview')}
          </Button>
        ) : null}
      </div>
    </form>
  );
}
