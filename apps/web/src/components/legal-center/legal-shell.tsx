import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { HomeLogoLink, AppFooter } from '@/components/brand';
import { LEGAL_DOCUMENTS } from '@/lib/legal/legal-center';

/**
 * Frame of every Legal Center page. `data-ws-root` makes it follow the Day/Night choice (the same themed scope the
 * auth pages use); layout uses logical properties so it mirrors in right-to-left languages.
 */
export function LegalShell({ activeSlug, children }: Readonly<{ activeSlug?: string | undefined; children: React.ReactNode }>) {
  const t = useTranslations('legal');
  return (
    <main data-ws-root="" className="min-h-screen bg-neutral-50 px-4 py-8 text-neutral-800 sm:px-6">
      <div className="mx-auto max-w-6xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <HomeLogoLink iconSize={36} />
          <Link href="/legal" className="text-sm font-medium text-brand-700 underline">{t('centerTitle')}</Link>
        </div>
        <div className="mt-8 grid gap-8 lg:grid-cols-[16rem_minmax(0,1fr)]">
          <nav aria-label={t('navLabel')} className="lg:sticky lg:top-6 lg:self-start">
            <ul className="space-y-1 text-sm">
              {LEGAL_DOCUMENTS.map((d) => {
                const active = d.slug === activeSlug;
                return (
                  <li key={d.slug}>
                    <Link
                      href={`/legal/${d.slug}`}
                      {...(active ? { 'aria-current': 'page' as const } : {})}
                      className={`block rounded-md px-3 py-2 ${active ? 'bg-brand-50 font-semibold text-brand-800' : 'text-neutral-700 hover:bg-neutral-100'}`}
                    >
                      {t(`docs.${d.key}`)}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
          <div className="min-w-0">{children}</div>
        </div>
        <AppFooter className="mt-10" />
      </div>
    </main>
  );
}
