'use client';

import { useActionState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  SUPPORTED_LOCALES,
  LOCALE_REGISTRY,
  LOCALE_LABELS,
  type BusinessDto,
  type BusinessCategoryDto,
} from '@echo-grid-feedback/shared-types';
import {
  updateBusinessSettingsAction,
  type BusinessSettingsFormState,
} from '@/lib/actions/business';
import { getCurrencyOptions, type CurrencyOption } from '@/lib/currencies';
import { Button, Input, Label, Select, TimezoneSelect } from '@/components/ui';

const initialState: BusinessSettingsFormState = {};

/**
 * `currencies` is computed ON THE SERVER by the page: Intl.DisplayNames knows different currency names in Node and in the browser (for example SLE),
 * so computing the labels in this client component made the server and client option text differ (a hydration mismatch). The tests render
 * the form without the prop and fall back to the same function.
 */
export function SettingsForm({ business, categories, currencies: serverCurrencies }: { business: BusinessDto; categories?: BusinessCategoryDto[]; currencies?: CurrencyOption[] }) {
  const [state, formAction, pending] = useActionState(updateBusinessSettingsAction, initialState);
  // i18n & Multi-Currency Block 4. LOCALE_LABELS is deliberately NOT run
  // through t() -- each language's name is shown in that language's own
  // script (e.g. "Français" even for an English-viewing admin), the same
  // convention every real-world language switcher uses, not a translated
  // string this component owns.
  const t = useTranslations('dashboard.settings');
  const locale = useLocale();
  const publicT = useTranslations('dashboard.publicProfile');
  const currencies = serverCurrencies ?? getCurrencyOptions(locale, business.defaultCurrency);

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="name">{t('nameLabel')}</Label>
        <Input id="name" name="name" defaultValue={business.name} required />
      </div>

      {categories && categories.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="categoryKey">{publicT('missing.category')}</Label>
          <Select id="categoryKey" name="categoryKey" defaultValue={business.categoryKey ?? ''}>
            <option value="">—</option>
            {business.categoryKey && !categories.some((c) => c.key === business.categoryKey) && <option value={business.categoryKey} disabled>{business.categoryKey}</option>}
            {categories.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
          </Select>
        </div>
      )}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="defaultLocale">{t('languageLabel')}</Label>
          <Select
            id="defaultLocale"
            name="defaultLocale"
            defaultValue={business.defaultLocale}
            required
          >
            {!LOCALE_REGISTRY[business.defaultLocale].available && (
              <option value={business.defaultLocale} disabled lang={business.defaultLocale}>
                {LOCALE_LABELS[business.defaultLocale]}
              </option>
            )}
            {SUPPORTED_LOCALES.map((locale) => (
              <option key={locale} value={locale}>
                {LOCALE_LABELS[locale]}
              </option>
            ))}
          </Select>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="defaultCurrency">{t('currencyLabel')}</Label>
          <Select
            id="defaultCurrency"
            name="defaultCurrency"
            defaultValue={business.defaultCurrency}
            required
          >
            {currencies.map((currency) => (
              <option key={currency.code} value={currency.code}>
                {currency.label}
              </option>
            ))}
          </Select>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="defaultTimezone">{t('timezoneLabel')}</Label>
          <TimezoneSelect
            id="defaultTimezone"
            name="defaultTimezone"
            defaultValue={business.defaultTimezone}
            searchLabel={t('timezoneSearchLabel')}
            searchPlaceholder={t('timezoneSearchPlaceholder')}
            required
          />
          <p className="text-xs text-neutral-500">{t('timezoneHint')}</p>
        </div>
      </div>

      {state.error && (
        <p role="alert" className="text-sm text-danger">
          {state.error}
        </p>
      )}
      {state.success && <p className="text-sm text-success">{t('success')}</p>}
      <Button type="submit" disabled={pending} className="w-fit">
        {pending ? t('submitPending') : t('submit')}
      </Button>
    </form>
  );
}
