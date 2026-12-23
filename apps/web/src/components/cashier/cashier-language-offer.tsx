'use client';

import { useState, useSyncExternalStore, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { LOCALE_LABELS, textDirection } from '@echo-grid-feedback/shared-types/src/i18n-core';
import { Button } from '@/components/ui';
import { acceptCashierLanguageOffer } from '@/lib/cashier/language-handoff-action';
import { readCashierLanguageOffer } from '@/lib/cashier/language-handoff';

const subscribe = (changed: () => void) => {
  window.addEventListener('hashchange', changed);
  return () => window.removeEventListener('hashchange', changed);
};

export function CashierLanguageOffer() {
  const router = useRouter();
  const t = useTranslations('common');
  const hash = useSyncExternalStore(subscribe, () => window.location.hash, () => '');
  const locale = readCashierLanguageOffer(hash);
  const [dismissed, dismiss] = useState(false);
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();
  if (!locale || dismissed) return null;

  function clearOffer() {
    if (window.location.hash === hash) {
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    }
    dismiss(true);
  }

  return (
    <section aria-label={t('language.label')} aria-busy={pending} className="mx-auto my-3 max-w-md space-y-2 rounded-md border border-neutral-300 p-3">
      <p>{t('language.label')}: <bdi lang={locale} dir={textDirection(locale)}>{LOCALE_LABELS[locale]}</bdi></p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={pending} onClick={() => startTransition(async () => {
          try {
            if (await acceptCashierLanguageOffer(locale)) {
              clearOffer();
              router.refresh();
            } else setFailed(true);
          } catch { setFailed(true); }
        })}>{t('actions.save')}</Button>
        <Button type="button" variant="outline" disabled={pending} onClick={clearOffer}>{t('actions.cancel')}</Button>
      </div>
      {failed && <p role="alert">{t('language.saveError')}</p>}
    </section>
  );
}
