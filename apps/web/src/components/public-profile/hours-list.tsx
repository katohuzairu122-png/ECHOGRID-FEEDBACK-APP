'use client';

import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';

const ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
type Hours = { day: string; closed: boolean; intervals: { open: string; close: string }[] }[];

/** Weekly opening hours. The visitor's own current weekday is highlighted after hydration (the server cannot know the visitor's time zone). */
export function HoursList({ hours }: { hours: Hours }) {
  const t = useTranslations('landing.lp.profilePage');
  const locale = useLocale();
  const [today, setToday] = useState<string | null>(null);
  useEffect(() => {
    setToday(ORDER[(new Date().getDay() + 6) % 7] ?? null);
  }, []);
  // 2024-01-01 is a Monday: used only to get the localized weekday names.
  const dayName = (day: string) => new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, 1 + Math.max(0, ORDER.indexOf(day as (typeof ORDER)[number])))));
  const byDay = new Map(hours.map((h) => [h.day, h]));
  return (
    <ul className="divide-y divide-neutral-100 text-sm" data-testid="profile-hours">
      {ORDER.filter((d) => byDay.has(d)).map((d) => {
        const h = byDay.get(d)!;
        const isToday = today === d;
        return (
          <li key={d} className={`flex items-center justify-between gap-4 py-2 ${isToday ? 'font-semibold text-brand-800' : 'text-neutral-700'}`} aria-current={isToday ? 'date' : undefined}>
            <span>
              {dayName(d)}
              {isToday ? <span className="ms-2 rounded-full bg-brand-100 px-2 py-0.5 text-xs text-brand-800">{t('today')}</span> : null}
            </span>
            <span dir="ltr" className="tabular-nums">
              {h.closed ? t('closed') : h.intervals.map((i) => `${i.open}–${i.close}`).join(' · ')}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
