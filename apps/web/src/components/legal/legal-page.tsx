import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Logo } from '@/components/brand';
import { SupportChannels } from './support-channels';

export const LEGAL_CONTACT_EMAIL = 'support@echo-grid.uk';
export const LEGAL_EFFECTIVE_DATE = '30 September 2026';

export function LegalPage({
  title,
  children,
}: Readonly<{ title: string; children: React.ReactNode }>) {
  const locale = useLocale();
  const legal = useTranslations('legal');
  const footer = useTranslations('landing.marketing.footer');
  return (
    <main className="min-h-screen bg-neutral-50 px-6 py-12 text-neutral-800">
      <article className="mx-auto max-w-3xl rounded-2xl border border-neutral-200 bg-white p-6 shadow-sm sm:p-10">
        <Link href="/" aria-label="Tentaship home" className="inline-flex">
          <Logo variant="full" iconSize={36} />
        </Link>
        {locale !== 'en' ? (
          <p role="note" className="mt-5 rounded-lg border border-neutral-200 p-3 text-sm">
            {legal('interimLink')} · {legal('meta.language')}: <span lang="en" dir="ltr">English</span>{' · '}
            <Link href="/legal" className="text-brand-700 underline">{legal('centerTitle')}</Link>
          </p>
        ) : null}
        <h1 lang="en" dir="ltr" className="mt-8 text-3xl font-bold text-neutral-950">{title}</h1>
        <p lang="en" dir="ltr" className="mt-2 text-sm text-neutral-500">Effective {LEGAL_EFFECTIVE_DATE}</p>
        <div lang="en" dir="ltr" className="mt-8 space-y-7 leading-7 [&_a]:text-brand-700 [&_a]:underline [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:text-neutral-950 [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:ps-6">
          {children}
        </div>
        <SupportChannels heading={footer('channels')} className="mt-10 border-t border-neutral-200 pt-6" />
        <nav aria-label={footer('legal')} className="mt-10 flex flex-wrap gap-x-5 gap-y-2 border-t border-neutral-200 pt-6 text-sm">
          <Link href="/legal">{legal('centerTitle')}</Link>
          <Link href="/support">{footer('support')}</Link>
          <Link href="/privacy">{footer('privacy')}</Link>
          <Link href="/terms">{footer('terms')}</Link>
          <Link href="/refunds">{footer('refunds')}</Link>
          <Link href="/cookies">{footer('cookies')}</Link>
        </nav>
      </article>
    </main>
  );
}
