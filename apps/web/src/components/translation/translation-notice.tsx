'use client';

import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { usePathname } from 'next/navigation';
import { TRANSLATION_NOTICE_VERSION, translationNoticeApplies } from '@echo-grid-feedback/shared-types/src/translation-notice';
import { Button } from '@/components/ui';
import { LanguageSelector } from '@/components/language-selector';
import { isReportPanelExcludedRoute } from '@/lib/quality-report-routes';
import { acknowledgeTranslationNoticeAction } from '@/lib/actions/translation-governance';

const storageKey = (locale: string) => `tentaship.translationNotice.${TRANSLATION_NOTICE_VERSION}.${locale}`;
const read = (key: string): boolean => { try { return window.localStorage.getItem(key) === '1'; } catch { return false; } };
const write = (key: string) => { try { window.localStorage.setItem(key, '1'); } catch { /* the notice simply shows again */ } };

/**
 * I18N-GOV-02C. A calm, non-modal notice shown once per language and notice version for a language that is machine-drafted and not professionally reviewed.
 * It never covers a transaction screen (same excluded routes as the report panel), always offers another language, and an acknowledgement is recorded server-side
 * only for a signed-in person. The wording (draft-1) is Owner-approved product copy; no legal approval is claimed, and the control that renders this stays off until the Owner activates it.
 */
export function TranslationNotice() {
  const t = useTranslations('common.translationNotice');
  const locale = useLocale();
  const pathname = usePathname() ?? '/';
  const [seen, setSeen] = useState(true); // closed until the stored choice has been read, so it never flashes
  useEffect(() => { setSeen(read(storageKey(locale))); }, [locale]);
  if (seen || !translationNoticeApplies(locale) || isReportPanelExcludedRoute(pathname)) return null;
  const understood = () => { write(storageKey(locale)); setSeen(true); void acknowledgeTranslationNoticeAction(pathname); };
  return (
    <section role="region" aria-labelledby="translation-notice-title" data-testid="translation-notice"
      className="mx-auto mt-2 flex w-[min(60rem,calc(100vw-1.5rem))] flex-col gap-2 rounded-lg border border-neutral-300 bg-white p-3 text-sm text-neutral-900 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <h2 id="translation-notice-title" className="font-semibold">{t('title')}</h2>
        <p className="mt-1 text-neutral-800">{t('body')}</p>
      </div>
      <div className="flex shrink-0 flex-col gap-2 sm:items-end">
        <div className="w-full sm:w-44" aria-label={t('chooseLanguage')}><LanguageSelector className="w-full" /></div>
        <Button type="button" onClick={understood}>{t('understood')}</Button>
      </div>
    </section>
  );
}
