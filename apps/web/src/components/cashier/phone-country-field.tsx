'use client';

import { forwardRef, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  defaultCountryIso,
  flagEmoji,
  searchTerritories,
  splitInternational,
  territoriesForDial,
  territoryForIso,
} from '@echo-grid-feedback/shared-types';
import { Input } from '@/components/ui';
import styles from '@/components/cashier/cashier-counter.module.css';

/**
 * CASHIER-CX-02K: the worldwide country selector and phone field for the cashier. The default country is the authorized branch's, never
 * derived from the interface language, currency or the customer's nationality; the cashier can change it, search by name or dial code, or
 * paste an international number, which selects its own country. The server normalises the same way (shared E.164 module).
 */
export const PhoneCountryField = forwardRef<HTMLInputElement, {
  branchCountryCode?: string | null;
  businessCountryCode?: string | null;
  defaultValue?: string;
  placeholder?: string;
}>(function PhoneCountryField({ branchCountryCode, businessCountryCode, defaultValue, placeholder }, ref) {
  const t = useTranslations('loyalty.staff.serve');
  const locale = useLocale();
  const [iso, setIso] = useState<string>(() => defaultCountryIso({ branchCountryCode, businessCountryCode }) ?? '');
  const [query, setQuery] = useState('');
  const initial = useRef(true);
  const selectRef = useRef<HTMLSelectElement>(null);
  const isoRef = useRef(iso);
  isoRef.current = iso;
  // A finished form action resets the form to its markup defaults, which would silently drop the chosen country from the select while the
  // state still holds it. The hidden field below keeps the submitted value; this puts the visible select back in step after any reset.
  useEffect(() => {
    const form = selectRef.current?.form;
    if (!form) return;
    const restore = () => setTimeout(() => { if (selectRef.current) selectRef.current.value = isoRef.current; }, 0);
    form.addEventListener('reset', restore);
    return () => form.removeEventListener('reset', restore);
  }, []);
  // A branch change re-seeds the default (the cashier screen is keyed by branch, so this is only a safety net).
  useEffect(() => {
    if (initial.current) { initial.current = false; return; }
    setIso(defaultCountryIso({ branchCountryCode, businessCountryCode }) ?? '');
  }, [branchCountryCode, businessCountryCode]);
  const names = useMemo(() => {
    try { return new Intl.DisplayNames([locale], { type: 'region' }); } catch { return null; }
  }, [locale]);
  const options = useMemo(() => {
    const found = searchTerritories(query, locale, 400);
    const selected = territoryForIso(iso);
    return selected && !found.some((x) => x.iso === selected.iso) ? [selected, ...found] : found;
  }, [query, locale, iso]);
  const label = (code: string, dial: string) => `${flagEmoji(code)} ${names?.of(code) ?? code} (+${dial})`;
  // A pasted or typed international number selects its own country (keeping the current one when it shares the dial code).
  const follow = (value: string) => {
    const text = value.trim().replace(/[\s().-]/g, '');
    const digits = text.startsWith('+') ? text.slice(1) : text.startsWith('00') ? text.slice(2) : null;
    if (digits === null) return;
    const split = splitInternational(digits);
    if (!split) return;
    const shared = territoriesForDial(split.dial);
    if (shared.length > 0 && !shared.some((x) => x.iso === iso)) setIso(shared[0]!.iso);
  };
  return (
    <>
      <Input
        className={styles.countrySearch}
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        aria-label={t('counter.countrySearch')}
        placeholder={t('counter.countrySearch')}
        autoComplete="off"
        spellCheck={false}
      />
      {query && options.length === 0 ? <p role="status" className={styles.hint}>{t('counter.noCountryMatch')}</p> : null}
      <div className={styles.lookupField}>
        <input type="hidden" name="countryIso" value={iso} />
        <select
          ref={selectRef}
          className={styles.country}
          aria-label={t('counter.callingCode')}
          value={iso}
          onChange={(event) => setIso(event.target.value)}
        >
          <option value="">{t('counter.international')}</option>
          {options.map((x) => <option key={x.iso} value={x.iso}>{label(x.iso, x.dial)}</option>)}
        </select>
        <Input
        ref={ref}
        id="token"
        name="token"
        defaultValue={defaultValue ?? ''}
        className={styles.token}
        placeholder={placeholder}
        dir="ltr"
        required
        autoFocus
        autoComplete="off"
        autoCapitalize="off"
        enterKeyHint="search"
        spellCheck={false}
        aria-describedby="token-hint"
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => follow(event.target.value)}
        onPaste={(event) => follow(event.clipboardData.getData('text'))}
      />
      </div>
    </>
  );
});
