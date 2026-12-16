'use client';

import { useActionState, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button, Input, Label, Textarea } from '@/components/ui';
import { resolveProfileFieldErrors, type ProfileFormMap } from '@/lib/public-profile-errors';
import { businessPublicProfileAction, type PublicProfileFormState } from '@/lib/actions/business-public-profile';
import {
  PROFILE_LOCALES,
  SOCIAL_PLATFORMS,
  WEEKDAYS,
  type ProfileLocale,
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
  defaultLocale,
}: {
  content: PublicProfileContent;
  version: number;
  canSubmit: boolean;
  publicationState: PublicationState;
  /** The language chosen when the business account was opened. Its name, summary and description are the required ones. */
  defaultLocale?: string;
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
  const pres = content.presentation ?? null;
  type DayRow = { closed: boolean; open: string; close: string };
  const [days, setDays] = useState<Record<string, DayRow>>(() =>
    Object.fromEntries(WEEKDAYS.map((d) => {
      const found = pres?.hours?.find((h) => h.day === d);
      return [d, { closed: found?.closed === true, open: found?.intervals?.[0]?.open ?? '', close: found?.intervals?.[0]?.close ?? '' }];
    })),
  );
  const [social, setSocial] = useState<Record<string, string>>(() => Object.fromEntries(SOCIAL_PLATFORMS.map((p) => [p, pres?.social?.find((s) => s.platform === p)?.url ?? ''])));
  const [email, setEmail] = useState(pres?.contact?.email ?? '');
  const [phone, setPhone] = useState(pres?.contact?.phone ?? '');
  const [publishProgramme, setPublishProgramme] = useState(pres?.publishProgramme === true);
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
    const hours = WEEKDAYS.flatMap((d): { day: string; closed?: boolean; intervals?: { open: string; close: string }[] }[] => {
      const r = days[d]!;
      if (r.closed) return [{ day: d, closed: true }];
      return r.open && r.close ? [{ day: d, intervals: [{ open: r.open, close: r.close }] }] : [];
    });
    const links = SOCIAL_PLATFORMS.filter((p) => social[p]!.trim() !== '').map((p) => ({ platform: p, url: social[p]!.trim() }));
    const presentation = hours.length > 0 || links.length > 0 || email.trim() || phone.trim() || publishProgramme
      ? { hours, social: links, contact: { email: email.trim() || null, phone: phone.trim() || null }, publishProgramme }
      : null;
    const body: PublicProfileContent = {
      presentation,
      websiteUrl: website.trim() || null,
      translations,
      locations: cleaned,
      streetAddressOptIn: cleaned.some((l) => l.streetAddress),
    };
    return JSON.stringify(body);
  }, [rows, website, locations, days, social, email, phone, publishProgramme]);

  // Required content (the API's submission rules): name, summary and description in the default language, and a city and country for each place.
  const primary: ProfileLocale = (PROFILE_LOCALES as readonly string[]).includes(defaultLocale ?? 'en') ? ((defaultLocale ?? 'en') as ProfileLocale) : 'en';
  const orderedLocales = [primary];
  const formRef = useRef<HTMLFormElement>(null);
  const [attempted, setAttempted] = useState(false);
  const missingText = (field: keyof TextRow) => rows[primary]![field].trim() === '';
  const filledLocations = locations.filter((l) => (l.label ?? '').trim() !== '' || (l.city ?? '').trim() !== '');
  const placeMissing = (l: PublicProfileLocation, field: 'city' | 'countryCode') => (field === 'countryCode' ? !/^[A-Za-z]{2}$/.test((l[field] ?? '').trim()) : !(l[field] ?? '').trim());
  const noLocation = filledLocations.length === 0;
  const anyMissing = missingText('displayName') || missingText('summary') || missingText('description') || noLocation
    || filledLocations.some((l) => !l.label.trim() || placeMissing(l, 'city') || placeMissing(l, 'countryCode'));
  useEffect(() => {
    if (attempted && anyMissing) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [attempted, anyMissing]);
  // BDPN-FIX-03C: the API's field-specific refusals, mapped to the exact control (positions follow the payload that was submitted).
  const formMap = useMemo<ProfileFormMap>(() => ({
    translationLocales: PROFILE_LOCALES.filter((locale) => rows[locale]!.displayName.trim() !== ''),
    primary,
    locationScreenIndexes: locations.flatMap((l, i) => ((l.label ?? '').trim() !== '' || (l.city ?? '').trim() !== '' ? [i] : [])),
    hourDays: WEEKDAYS.filter((d) => (days[d]!.closed) || (days[d]!.open && days[d]!.close)),
    socialPlatforms: SOCIAL_PLATFORMS.filter((p) => social[p]!.trim() !== ''),
  }), [rows, primary, locations, days, social]);
  const server = useMemo(() => resolveProfileFieldErrors(state.fieldErrors ?? [], formMap), [state.fieldErrors, formMap]);
  const focusedFor = useRef<unknown>(null);
  useEffect(() => {
    if (!state.fieldErrors || focusedFor.current === state.fieldErrors || server.ordered.length === 0) return;
    focusedFor.current = state.fieldErrors;
    const target = document.getElementById(server.ordered[0]!.id);
    target?.scrollIntoView?.({ block: 'center' });
    target?.focus();
  }, [state.fieldErrors, server]);
  const serverProps = (id: string) => (server.byId[id] ? { 'aria-invalid': true as const, 'aria-describedby': `${id}-error`, className: 'border-danger ring-1 ring-danger' } : {});
  const ServerMessage = ({ id }: { id: string }) => (server.byId[id] ? <p id={`${id}-error`} role="alert" className="text-xs font-medium text-danger" data-testid="field-error">{t(`fieldErrors.${server.byId[id]!.messageKey}`)}</p> : null);
  const flag = (bad: boolean) => (attempted && bad ? { 'aria-invalid': true, className: 'border-danger ring-1 ring-danger' } : {});
  const Tag = ({ required }: { required: boolean }) => (
    <span className={`ms-2 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${required ? 'bg-amber-100 text-amber-900' : 'bg-neutral-100 text-neutral-600'}`} data-testid={required ? 'tag-required' : 'tag-optional'}>
      {required ? t('required') : t('optional')}
    </span>
  );
  const Missing = ({ show }: { show: boolean }) => (attempted && show ? <p role="alert" className="text-xs font-medium text-danger">{t('fieldMissing')}</p> : null);

  const setRow = (locale: string, patch: Partial<TextRow>) => setRows((current) => ({ ...current, [locale]: { ...current[locale]!, ...patch } }));
  const setLocation = (index: number, patch: Partial<PublicProfileLocation>) =>
    setLocations((current) => current.map((l, i) => (i === index ? { ...l, ...patch } : l)));

  return (
    <form ref={formRef} action={formAction} className="flex flex-col gap-6" aria-busy={pending}>
      <input type="hidden" name="content" value={payload} />
      <input type="hidden" name="version" value={version} />

      <p className="text-sm text-neutral-700" data-testid="required-legend">{t('requiredLegend')}</p>
      {attempted && anyMissing ? <p role="alert" className="rounded-md border border-danger p-3 text-sm font-medium text-danger">{t('fieldMissingSummary')}</p> : null}

      {orderedLocales.map((locale) => (
        <fieldset key={locale} className="flex flex-col gap-3 rounded-lg border border-neutral-200 p-4" lang={locale} dir={locale === 'ar' ? 'rtl' : 'ltr'}>
          <legend className="px-1 text-sm font-semibold text-neutral-800">{t(`locales.${locale}`)} <Tag required={locale === primary} /></legend>
          <p className="text-xs text-neutral-600">{locale === primary ? t('defaultLanguageNote') : t('optionalTranslation')}</p>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`pp-name-${locale}`}>{t('displayName')}{locale === primary ? <Tag required /> : <Tag required={false} />}</Label>
            <Input id={`pp-name-${locale}`} {...(locale === primary ? flag(missingText('displayName')) : {})} {...serverProps(`pp-name-${locale}`)} value={rows[locale]!.displayName} maxLength={80} onChange={(e) => setRow(locale, { displayName: e.target.value })} />
            {locale === primary ? <Missing show={missingText('displayName')} /> : null}
            <ServerMessage id={`pp-name-${locale}`} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`pp-summary-${locale}`}>{t('summary')}{locale === primary ? <Tag required /> : <Tag required={false} />}</Label>
            <Input id={`pp-summary-${locale}`} {...(locale === primary ? flag(missingText('summary')) : {})} {...serverProps(`pp-summary-${locale}`)} value={rows[locale]!.summary} maxLength={160} onChange={(e) => setRow(locale, { summary: e.target.value })} />
            {locale === primary ? <Missing show={missingText('summary')} /> : null}
            <ServerMessage id={`pp-summary-${locale}`} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`pp-desc-${locale}`}>{t('description')}{locale === primary ? <Tag required /> : <Tag required={false} />}</Label>
            <Textarea id={`pp-desc-${locale}`} {...(locale === primary ? flag(missingText('description')) : {})} {...serverProps(`pp-desc-${locale}`)} rows={4} value={rows[locale]!.description} maxLength={1000} onChange={(e) => setRow(locale, { description: e.target.value })} />
            {locale === primary ? <Missing show={missingText('description')} /> : null}
            <ServerMessage id={`pp-desc-${locale}`} />
          </div>
        </fieldset>
      ))}

      <div className="flex flex-col gap-1">
        <Label htmlFor="pp-website">{t('website')}<Tag required={false} /></Label>
        <Input id="pp-website" {...serverProps('pp-website')} type="url" inputMode="url" placeholder="https://" value={website} onChange={(e) => setWebsite(e.target.value)} />
        <ServerMessage id="pp-website" />
        <p className="text-xs text-neutral-500">{t('websiteHint')}</p>
      </div>

      <div className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold text-neutral-800">{t('locationsTitle')}<Tag required /></h3>
        <Missing show={noLocation} />
        <p className="text-xs text-neutral-500">{t('locationsHint')}</p>
        {locations.map((location, index) => (
          <div key={index} className="grid gap-3 rounded-lg border border-neutral-200 p-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1 sm:col-span-2">
              <Label htmlFor={`pp-loc-label-${index}`}>{t('locationLabel')}<Tag required /></Label>
              <Input id={`pp-loc-label-${index}`} {...flag(filledLocations.includes(location) && !location.label.trim())} {...serverProps(`pp-loc-label-${index}`)} value={location.label} maxLength={100} onChange={(e) => setLocation(index, { label: e.target.value })} />
              <ServerMessage id={`pp-loc-label-${index}`} />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor={`pp-loc-city-${index}`}>{t('city')}<Tag required /></Label>
              <Input id={`pp-loc-city-${index}`} {...flag(filledLocations.includes(location) && placeMissing(location, 'city'))} {...serverProps(`pp-loc-city-${index}`)} value={location.city ?? ''} maxLength={80} onChange={(e) => setLocation(index, { city: e.target.value })} />
              <ServerMessage id={`pp-loc-city-${index}`} />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor={`pp-loc-country-${index}`}>{t('country')}<Tag required /></Label>
              <Input id={`pp-loc-country-${index}`} {...flag(filledLocations.includes(location) && placeMissing(location, 'countryCode'))} {...serverProps(`pp-loc-country-${index}`)} value={location.countryCode ?? ''} maxLength={2} placeholder="GB" autoCapitalize="characters" onChange={(e) => setLocation(index, { countryCode: e.target.value.toUpperCase() })} />
              <ServerMessage id={`pp-loc-country-${index}`} />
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

      <fieldset className="flex min-w-0 flex-col gap-3 rounded-lg border border-neutral-200 p-4">
        <legend className="px-1 text-sm font-semibold text-neutral-800">{t('hoursTitle')}<Tag required={false} /></legend>
        <p className="text-xs text-neutral-500">{t('hoursHint')}</p>
        {WEEKDAYS.map((d) => (
          <div key={d} className="flex flex-col gap-1"><div className="grid grid-cols-[4.5rem_minmax(0,1fr)_minmax(0,1fr)] items-center sm:grid-cols-[5rem_minmax(0,1fr)_minmax(0,1fr)_auto] gap-2 text-sm">
            <span>{t(`days.${d}`)}</span>
            <Input id={`pp-hours-${d}-open`} {...serverProps(`pp-hours-${d}-open`)} type="time" aria-label={`${t(`days.${d}`)} ${t('opens')}`} disabled={days[d]!.closed} value={days[d]!.open} onChange={(e) => setDays((c) => ({ ...c, [d]: { ...c[d]!, open: e.target.value } }))} />
            <Input type="time" aria-label={`${t(`days.${d}`)} ${t('closes')}`} disabled={days[d]!.closed} value={days[d]!.close} onChange={(e) => setDays((c) => ({ ...c, [d]: { ...c[d]!, close: e.target.value } }))} />
            <label className="col-span-3 flex items-center gap-1 text-xs sm:col-span-1">
              <input type="checkbox" checked={days[d]!.closed} onChange={(e) => setDays((c) => ({ ...c, [d]: { ...c[d]!, closed: e.target.checked } }))} />
              {t('closedLabel')}
            </label>
          </div><ServerMessage id={`pp-hours-${d}-open`} /></div>
        ))}
      </fieldset>

      <fieldset className="flex flex-col gap-3 rounded-lg border border-neutral-200 p-4">
        <legend className="px-1 text-sm font-semibold text-neutral-800">{t('contactTitle')}<Tag required={false} /></legend>
        <p className="text-xs text-neutral-500">{t('contactHint')}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <Label htmlFor="pp-email">{t('contactEmail')}</Label>
            <Input id="pp-email" {...serverProps('pp-email')} type="email" value={email} maxLength={254} onChange={(e) => setEmail(e.target.value)} />
            <ServerMessage id={"pp-email"} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="pp-phone">{t('contactPhone')}</Label>
            <Input id="pp-phone" {...serverProps('pp-phone')} type="tel" inputMode="tel" placeholder="+441134960000" value={phone} maxLength={20} onChange={(e) => setPhone(e.target.value)} />
            <ServerMessage id={"pp-phone"} />
          </div>
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-3 rounded-lg border border-neutral-200 p-4">
        <legend className="px-1 text-sm font-semibold text-neutral-800">{t('socialTitle')}<Tag required={false} /></legend>
        <p className="text-xs text-neutral-500">{t('socialHint')}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {SOCIAL_PLATFORMS.map((p) => (
            <div key={p} className="flex flex-col gap-1">
              <Label htmlFor={`pp-social-${p}`}>{t(`platforms.${p}`)}</Label>
              <Input id={`pp-social-${p}`} {...serverProps(`pp-social-${p}`)} type="url" inputMode="url" placeholder="https://" value={social[p]!} onChange={(e) => setSocial((c) => ({ ...c, [p]: e.target.value }))} />
              <ServerMessage id={`pp-social-${p}`} />
            </div>
          ))}
        </div>
      </fieldset>

      <div className="flex flex-col gap-1 rounded-lg border border-neutral-200 p-4">
        <label className="flex items-start gap-2 text-sm font-medium text-neutral-800">
          <input type="checkbox" className="mt-1" checked={publishProgramme} onChange={(e) => setPublishProgramme(e.target.checked)} />
          <span>{t('publishProgramme')}</span>
        </label>
        <p className="text-xs text-neutral-500">{t('publishProgrammeHint')}</p>
        <p className="mt-2 text-xs text-neutral-500">{t('mediaNote')}</p>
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
          <Button type="submit" name="intent" value="saveSubmit" disabled={pending}
            onClick={(e) => { if (anyMissing) { e.preventDefault(); setAttempted(true); formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(); } }}>
            {publicationState === 'published' ? t('sendUpdateForReview') : t('sendForReview')}
          </Button>
        ) : null}
      </div>
    </form>
  );
}
