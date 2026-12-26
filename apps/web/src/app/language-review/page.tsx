import type { Metadata } from 'next';
import Link from 'next/link';
import { Logo } from '@/components/brand';
import { LOCALE_REGISTRY } from '@echo-grid-feedback/shared-types';
import { loadMessages } from '@/i18n/load-messages';
import { filterRows, isReviewableLocale, namespacesOf, pageOf, reviewRows, REVIEWABLE_LOCALES } from '@/lib/language-review';
import { SuggestionForm } from './suggestion-form';

export const metadata: Metadata = { title: 'Language review', robots: { index: false, follow: false } };

type Params = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const one = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] ?? '' : v ?? '');

/**
 * Public language review. A signed-out visitor reads the English source beside a machine-drafted translation and may suggest better wording. Each
 * suggestion is an anonymous "wrong translation" report (no identity, no reply, never published). Legal, consent and governing copy is not listed.
 */
export default async function LanguageReviewPage({ searchParams }: Params) {
  const sp = await searchParams;
  const requested = one(sp.locale);
  const locale = isReviewableLocale(requested) ? requested : null;
  const q = one(sp.q).slice(0, 80);
  const ns = one(sp.ns).slice(0, 40);

  const rows = locale ? reviewRows(await loadMessages('en'), await loadMessages(locale)) : [];
  const filtered = filterRows(rows, q, ns);
  const view = pageOf(filtered, Number(one(sp.page)));
  const dir = locale ? LOCALE_REGISTRY[locale].direction : 'ltr';
  const link = (page: number) => `/language-review?${new URLSearchParams({ locale: locale ?? '', ...(q ? { q } : {}), ...(ns ? { ns } : {}), page: String(page) })}`;

  return (
    <main className="min-h-screen bg-neutral-50 px-4 py-10 text-neutral-800 sm:px-6">
      <section className="mx-auto max-w-3xl rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm sm:p-8">
        <Link href="/" aria-label="Tentaship home" className="inline-flex"><Logo variant="full" iconSize={36} /></Link>
        <h1 className="mt-6 text-2xl font-bold text-neutral-950">Help us improve the translations</h1>
        <p className="mt-2 text-sm leading-6 text-neutral-700">
          Most languages in Tentaship are machine-drafted and not yet reviewed by a qualified translator. Choose your language, compare each string with the English
          original and suggest better wording. You do not need an account. We do not collect your name or email, and we cannot reply. Suggestions are reviewed
          by the Tentaship team and are never shown publicly. Legal and consent wording is not listed here.
        </p>
        <nav aria-label="Languages" className="mt-5 flex flex-wrap gap-2">
          {REVIEWABLE_LOCALES.map((l) => (
            <Link key={l} href={`/language-review?locale=${l}`} aria-current={l === locale ? 'page' : undefined} lang={l}
              className={`min-h-11 rounded-full border px-3 py-2 text-sm ${l === locale ? 'border-brand-700 bg-brand-50 font-semibold' : 'border-neutral-300'}`}>
              {LOCALE_REGISTRY[l].nativeName}
            </Link>
          ))}
        </nav>
        {locale ? (
          <>
            <form method="get" className="mt-5 flex flex-wrap items-end gap-3" role="search">
              <input type="hidden" name="locale" value={locale} />
              <div><label htmlFor="q" className="block text-sm font-medium">Search</label>
                <input id="q" name="q" defaultValue={q} maxLength={80} className="min-h-11 rounded-md border border-neutral-300 px-2 text-sm" /></div>
              <div><label htmlFor="ns" className="block text-sm font-medium">Area</label>
                <select id="ns" name="ns" defaultValue={ns} className="min-h-11 rounded-md border border-neutral-300 px-2 text-sm">
                  <option value="">All</option>
                  {namespacesOf(rows).map((n) => <option key={n} value={n}>{n}</option>)}
                </select></div>
              <button type="submit" className="min-h-11 rounded-md border border-neutral-400 px-4 text-sm font-medium">Filter</button>
            </form>
            <p className="mt-4 text-sm text-neutral-700">{filtered.length} strings · page {view.page} of {view.pages}</p>
            <ol className="mt-3 space-y-4">
              {view.items.map((row) => (
                <li key={row.key} className="rounded-xl border border-neutral-200 p-4">
                  <p className="text-xs text-neutral-600" dir="ltr">{row.key}</p>
                  <p className="mt-2 text-sm"><span className="font-medium">English: </span>{row.english}</p>
                  <p className="mt-1 text-sm" lang={locale} dir={dir}><span className="font-medium">{LOCALE_REGISTRY[locale].englishName}: </span>{row.translated}</p>
                  <details className="mt-2">
                    <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium text-brand-700">Suggest a correction</summary>
                    <SuggestionForm locale={locale} translationKey={row.key} dir={dir} />
                  </details>
                </li>
              ))}
            </ol>
            <nav aria-label="Pages" className="mt-5 flex justify-between text-sm">
              {view.page > 1 ? <Link href={link(view.page - 1)} className="min-h-11 py-2 underline">Previous</Link> : <span />}
              {view.page < view.pages ? <Link href={link(view.page + 1)} className="min-h-11 py-2 underline">Next</Link> : <span />}
            </nav>
          </>
        ) : <p className="mt-5 text-sm text-neutral-700">Choose a language above to begin.</p>}
      </section>
    </main>
  );
}
