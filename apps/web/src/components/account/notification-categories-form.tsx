'use client';

import { useActionState, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { CustomerNotificationCategoriesDto, CustomerNotificationCategoryKey } from '@echo-grid-feedback/shared-types';
import { saveNotificationCategoriesAction, type NotificationCategoriesFormState } from '@/lib/actions/customer-notification-categories';
import { Button } from '@/components/ui';

const initial: NotificationCategoriesFormState = {};
/** A round, filled selector like the approved reference; the native checkbox stays underneath, so keyboard, focus and screen readers are unchanged. */
const CHECK = "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'><path d='M3.5 8.5l3 3 6-7' fill='none' stroke='%23052e24' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/></svg>\")";

/** GCLAP-01E (roadmap page 06). Required notifications are shown locked and are never submitted; the ten optional categories default to off. */
export function NotificationCategoriesForm({ value }: { value: CustomerNotificationCategoriesDto }) {
  const t = useTranslations('loyalty.customer.notificationCategories');
  const [state, action, pending] = useActionState(saveNotificationCategoriesAction, initial);
  const [checked, setChecked] = useState<Record<string, boolean>>(() => Object.fromEntries(value.optional.map((c) => [c.category, c.enabled])));
  const setAll = (on: boolean) => setChecked(Object.fromEntries(value.optional.map((c) => [c.category, on])));
  return (
    <form action={action} className="flex flex-col gap-5" data-testid="notification-categories-form">
      <section aria-labelledby="nc-required" className="flex flex-col gap-1">
        <h3 id="nc-required" className="text-sm font-medium text-neutral-600">{t('required')}</h3>
        <ul className="divide-y divide-current/10">
          {value.required.map((key) => (
            <li key={key} className="flex min-h-11 items-center justify-between gap-3 py-2" data-testid={`nc-required-${key}`}>
              <span className="min-w-0 break-words">{t(`labels.${key}`)}</span>
              <svg role="img" aria-label={t('required')} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-emerald-500">
                <rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" />
              </svg>
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="nc-optional" className="flex flex-col gap-2 border-t border-current/10 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="nc-optional" className="text-lg font-semibold">{t('optional')}</h3>
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setAll(true)} data-testid="nc-enable-all">{t('enableAll')}</Button>
            <Button type="button" variant="outline" size="sm" onClick={() => setAll(false)} data-testid="nc-disable-all">{t('disableAll')}</Button>
          </div>
        </div>
        <ul className="flex flex-col">
          {value.optional.map(({ category }) => (
            <li key={category}>
              <label className="flex min-h-11 cursor-pointer items-center gap-3 py-2">
                <input
                  type="checkbox"
                  name={category}
                  data-testid={`nc-${category}`}
                  className="size-5 shrink-0 appearance-none rounded-full border-2 border-current/40 bg-center bg-no-repeat checked:border-emerald-500 checked:bg-emerald-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-500"
                  style={checked[category] === true ? { backgroundImage: CHECK, backgroundSize: '70%' } : undefined}
                  checked={checked[category] === true}
                  onChange={(e) => setChecked((prev) => ({ ...prev, [category satisfies CustomerNotificationCategoryKey]: e.target.checked }))}
                />
                <span className="min-w-0 break-words">{t(`labels.${category}`)}</span>
              </label>
            </li>
          ))}
        </ul>
      </section>
      <p className="text-sm text-neutral-600">{t('footnote')}</p>
      {state.error ? <p role="alert" className="text-sm text-danger">{t('saveFailed')}</p> : null}
      {state.saved ? <p role="status" className="text-sm text-green-700">{t('saved')}</p> : null}
      <Button type="submit" disabled={pending}>{t('save')}</Button>
    </form>
  );
}
