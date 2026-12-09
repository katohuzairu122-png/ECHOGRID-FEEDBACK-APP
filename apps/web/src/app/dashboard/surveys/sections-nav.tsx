'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';

const SECTIONS = [
  { key: 'overview', href: '/dashboard/surveys' },
  { key: 'mySurveys', href: '/dashboard/surveys/my' },
  { key: 'templates', href: '/dashboard/surveys/templates' },
  { key: 'distribution', href: '/dashboard/surveys/distribution' },
  { key: 'responses', href: '/dashboard/surveys/responses' },
  { key: 'analytics', href: '/dashboard/surveys/analytics' },
] as const;

/** The six internal Surveys sections under the one top-level Surveys destination. Wraps (no horizontal page scroll) on a phone. */
export function SurveysSectionsNav() {
  const t = useTranslations('dashboard.surveys.nav');
  const pathname = usePathname() ?? '';
  return (
    <nav aria-label={t('label')}>
      <ul className="flex flex-wrap gap-2">
        {SECTIONS.map(({ key, href }) => {
          const current = href === '/dashboard/surveys' ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
          return (
            <li key={key}>
              <Link
                href={href}
                aria-current={current ? 'page' : undefined}
                className={`inline-flex min-h-11 items-center rounded-md border px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 ${
                  current ? 'border-brand-700 bg-brand-50 text-brand-900' : 'border-neutral-200 text-neutral-700 hover:bg-neutral-50'
                }`}
              >
                {t(key)}
              </Link>
            </li>
          );
        })}
        <li className="ms-auto">
          <Link
            href="/dashboard/surveys/new"
            aria-current={pathname === '/dashboard/surveys/new' ? 'page' : undefined}
            className="inline-flex min-h-11 items-center rounded-md bg-brand-700 px-3 text-sm font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            {t('newSurvey')}
          </Link>
        </li>
      </ul>
    </nav>
  );
}
