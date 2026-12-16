'use client';

import { useId, useState, useSyncExternalStore, useTransition } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { DEFAULT_LOCALE, LOCALE_REGISTRY, textDirection } from '@echo-grid-feedback/shared-types';
import { Input, Select } from '@/components/ui';
import { runtimeLocaleChoices, searchRuntimeLocales, selectRuntimeLocale } from '@/i18n/runtime-locales';
import { useLanguagePreview } from './language-runtime-context';
import { setLanguageAction } from '@/lib/actions/language';

// Server-rendered controls must not accept changes until React attaches handlers.
const subscribeHydration = () => () => {};
const clientHydrated = () => true;
const serverHydrated = () => false;

/**
 * The single shared language selector for customer and public surfaces.
 * Each language is shown in its own name (not translated). Choosing one saves
 * it (cookie, plus the customer's account when signed in) and refreshes.
 */
export function LanguageSelector({ className, browserOnly = false }: { className?: string; browserOnly?: boolean }) {
  const t = useTranslations('common.language');
  const preview = useLanguagePreview();
  const locale = selectRuntimeLocale(useLocale(), preview) ?? DEFAULT_LOCALE;
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const hydrated = useSyncExternalStore(subscribeHydration, clientHydrated, serverHydrated);
  const disabled = !hydrated || pending;
  const id = useId();
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const [failed, setFailed] = useState(false);
  const available = runtimeLocaleChoices(preview);
  const matches = searchRuntimeLocales(available, query);
  // Keep the currently saved choice visible while the user searches.
  const choices = available.filter((code) => code === locale || matches.includes(code));

  return (
    <div className={className}>
      <label htmlFor={id} className="sr-only">
        {t('label')}
      </label>
      <button
        type="button"
        className="mt-1 inline-flex min-h-6 items-center text-sm underline underline-offset-2 focus-visible:outline-2"
        aria-expanded={searching}
        aria-controls={searching ? `${id}-search` : undefined}
        disabled={disabled}
        onClick={() => {
          setQuery('');
          setSearching(!searching);
        }}
      >
        {t(searching ? 'closeSearch' : 'search')}
      </button>
      {searching && (
        <div className="mb-1">
          <label htmlFor={`${id}-search`} className="sr-only">{t('search')}</label>
          <Input
            id={`${id}-search`}
            type="search"
            value={query}
            placeholder={t('search')}
            onChange={(event) => setQuery(event.target.value)}
            disabled={disabled}
          />
          {!matches.length && <p role="status" className="mt-1 text-xs">{t('noMatches')}</p>}
        </div>
      )}
      <Select
        id={id}
        value={locale}
        disabled={disabled}
        aria-busy={disabled}
        onChange={(event) => {
          const next = event.target.value;
          setFailed(false);
          startTransition(async () => {
            try {
              const result = browserOnly ? await setLanguageAction(next, true) : await setLanguageAction(next);
              if (!result.ok) {
                setFailed(true);
                return;
              }
              setQuery('');
              setSearching(false);
              router.refresh();
            } catch {
              setFailed(true);
            }
          });
        }}
      >
        {choices.map((code) => (
          <option key={code} value={code} lang={code} dir={textDirection(code)}>
            {LOCALE_REGISTRY[code].nativeName}
          </option>
        ))}
      </Select>
      {failed && <p role="alert" className="mt-1 text-xs">{t('saveError')}</p>}
    </div>
  );
}
