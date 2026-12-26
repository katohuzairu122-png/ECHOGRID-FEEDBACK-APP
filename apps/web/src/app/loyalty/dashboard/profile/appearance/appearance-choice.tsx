'use client';

import { useTranslations } from 'next-intl';
import { useTheme } from '@/components/theme/theme-provider';

const OPTIONS = ['light', 'dark', 'system'] as const;
const LABEL = { light: 'themeLight', dark: 'themeDark', system: 'themeSystem' } as const;

/** GCLAP-01 (account list, Appearance): the existing theme preference (applies at once, no reload). Presentation only. */
export function AppearanceChoice() {
  const t = useTranslations('loyalty.customer.accountHub');
  const { preference, setPreference } = useTheme();
  return (
    <fieldset className="flex flex-col" data-testid="appearance-choice">
      <legend className="sr-only">{t('appearance')}</legend>
      {OPTIONS.map((option) => (
        <label key={option} className="flex min-h-11 cursor-pointer items-center gap-3 py-2">
          <input type="radio" name="appearance" value={option} checked={preference === option} onChange={() => setPreference(option)} className="size-5 shrink-0 accent-emerald-500" data-testid={`appearance-${option}`} />
          <span>{t(LABEL[option])}</span>
        </label>
      ))}
    </fieldset>
  );
}
