'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';

/**
 * SURVEY-01: four views. Templates, Distribution and Responses keep their routes (nothing is removed) and are reached from inside
 * their view as secondary links, so the section does not grow a long tab bar.
 */
const SECTIONS = [
  { key: 'overview', href: '/dashboard/surveys', also: [] as string[] },
  { key: 'create', href: '/dashboard/surveys/new', also: ['/dashboard/surveys/templates'] },
  { key: 'mySurveys', href: '/dashboard/surveys/my', also: ['/dashboard/surveys/distribution', '/dashboard/surveys/campaigns'] },
  { key: 'insights', href: '/dashboard/surveys/analytics', also: ['/dashboard/surveys/responses'] },
] as const;
const SECONDARY: Record<string, ReadonlyArray<{ key: 'newSurvey' | 'templates' | 'mySurveys' | 'distribution' | 'analytics' | 'responses' | 'campaigns'; href: string }>> = {
  create: [{ key: 'newSurvey', href: '/dashboard/surveys/new' }, { key: 'templates', href: '/dashboard/surveys/templates' }],
  mySurveys: [{ key: 'mySurveys', href: '/dashboard/surveys/my' }, { key: 'distribution', href: '/dashboard/surveys/distribution' }],
  insights: [{ key: 'analytics', href: '/dashboard/surveys/analytics' }, { key: 'responses', href: '/dashboard/surveys/responses' }],
};

/** The four internal Surveys views under the one top-level Surveys destination. Wraps (no horizontal page scroll) on a phone. */
export function SurveysSectionsNav({ campaigns = false }: { campaigns?: boolean }) {
  const t = useTranslations('dashboard.surveys.nav');
  const tn = useTranslations('loyalty.surveyFormats.nav');
  const pathname = usePathname() ?? '';
  const within = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const active = SECTIONS.find((s) => (s.href === '/dashboard/surveys' ? pathname === s.href : within(s.href) || s.also.some(within)));
  const tc = useTranslations('dashboard.campaigns');
  const base = active ? (SECONDARY[active.key] ?? []) : [];
  // TCSA: shown only while the commercial campaign control is on; the screen and API stay fail-closed regardless.
  const secondary = campaigns && active?.key === 'mySurveys' ? [...base, { key: 'campaigns' as const, href: '/dashboard/surveys/campaigns' }] : base;
  return (
    <nav aria-label={t('label')} className="flex flex-col gap-2">
      <ul className="flex flex-wrap gap-2">
        {SECTIONS.map(({ key }, i) => {
          const { href } = SECTIONS[i]!;
          const current = active?.key === key;
          return (
            <li key={key}>
              <Link
                href={href}
                aria-current={current ? 'page' : undefined}
                className={`inline-flex min-h-11 items-center rounded-md border px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 ${
                  current ? 'border-brand-700 bg-brand-50 text-brand-900' : 'border-neutral-200 text-neutral-700 hover:bg-neutral-50'
                }`}
              >
                {key === 'create' || key === 'insights' ? tn(key) : t(key)}
              </Link>
            </li>
          );
        })}
      </ul>
      {secondary.length > 1 ? (
        <ul className="flex flex-wrap gap-x-4 gap-y-1" data-testid="surveys-secondary-nav">
          {secondary.map(({ key, href }) => (
            <li key={href}>
              <Link href={href} aria-current={pathname === href ? 'page' : undefined} className={`inline-flex min-h-11 items-center text-sm underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 ${pathname === href ? 'font-semibold text-brand-900 underline' : 'text-neutral-700 hover:underline'}`}>
                {key === 'campaigns' ? tc('nav') : t(key)}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </nav>
  );
}
