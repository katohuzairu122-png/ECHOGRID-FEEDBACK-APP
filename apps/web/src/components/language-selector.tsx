'use client';

import { useId, useState, useSyncExternalStore, useTransition } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { DEFAULT_LOCALE, textDirection } from '@echo-grid-feedback/shared-types/src/i18n-core';
import { LOCALE_REGISTRY } from '@echo-grid-feedback/shared-types/src/locale-registry';
import { Input, Select } from '@/components/ui';
import { runtimeLocaleChoices, searchRuntimeLocales, selectRuntimeLocale } from '@/i18n/runtime-locales';
import { useLanguagePreview } from './language-runtime-context';
import { setLanguageAction } from '@/lib/actions/language';

// Server-rendered controls must not accept changes until React attaches handlers.
const subscribeHydration = () => () => {};
const clientHydrated = () => true;
const serverHydrated = () => false;

/**
 * The short, uppercase code shown when the selector is collapsed in navigation (EN, AR, ZH...): the registry code's primary subtag, so
 * `zh-Hans` reads ZH. Derived from the registry code, never typed by hand.
 */
export function localeShortCode(code: string): string {
  return code.split('-')[0]!.toUpperCase();
}

/**
 * The single shared language selector for customer and public surfaces.
 * Each language is shown in its own name (not translated). Choosing one saves
 * it (cookie, plus the customer's account when signed in) and refreshes.
 */
export function LanguageSelector({ className, browserOnly = false, compact = false, toolbar = false }: { className?: string; browserOnly?: boolean; /** Persistent toolbar placement (ADMIN-UX-01B): no separate search control and a 44 px target; the native list stays searchable by typing. */ toolbar?: boolean; /** Navigation placement: collapsed it shows the short code; the open list shows the native name with its code. */ compact?: boolean }) {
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

  // One native <select> serves both layouts, so keyboard, screen-reader and mobile-picker behaviour is identical. In the compact layout it is
  // laid transparently over the short code, which is what the eye sees while it is collapsed.
  const select = (
    <Select
      id={id}
      {...(compact ? { className: 'absolute inset-0 h-full w-full cursor-pointer border-0 bg-transparent px-0 opacity-0' } : {})}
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
          {compact ? `${LOCALE_REGISTRY[code].nativeName} · ${localeShortCode(code)}` : LOCALE_REGISTRY[code].nativeName}
        </option>
      ))}
    </Select>
  );

  return (
    <div className={className}>
      <label htmlFor={id} className="sr-only">
        {t('label')}
      </label>
      {!toolbar && <button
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
      </button>}
      {searching && !toolbar && (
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
      {compact ? (
        <div className={`relative inline-flex ${toolbar ? 'h-11 min-w-11' : 'mt-1 h-8 min-w-[3.25rem]'} items-center justify-center rounded-md border border-neutral-300 bg-white text-sm font-semibold text-neutral-900 focus-within:ring-2 focus-within:ring-brand-600 has-[:disabled]:opacity-50`}>
          <span aria-hidden="true" className="pointer-events-none flex items-center gap-1 px-2" data-language-code="">
            {localeShortCode(locale)}
            <svg width="10" height="10" viewBox="0 0 10 10" focusable="false"><path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </span>
          {select}
        </div>
      ) : (
        select
      )}
      {failed && <p role="alert" className="mt-1 text-xs">{t('saveError')}</p>}
    </div>
  );
}
