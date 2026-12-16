import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';

/**
 * The one shared footer. LEGAL-CENTER-01B adds the Legal Center links. Terms, Privacy and Cookies keep pointing at the
 * existing /terms, /privacy and /cookies pages (the current fallback) so no user journey changes until a replacement
 * document has been approved and published; the document-specific links go to the Legal Center.
 */
export function AppFooter({ className }: { className?: string | undefined }) {
  const t = useTranslations('legal.footer');
  const footer = useTranslations('landing.marketing.footer');
  // WCAG 2.2 SC 2.5.8: each footer link keeps a target at least 24 px tall (found by the PCC-18E phone-width scan).
  const link = 'inline-flex min-h-6 items-center underline-offset-2 hover:text-neutral-900 hover:underline';
  return (
    <footer className={cn('space-y-2 py-6 text-center text-xs text-neutral-500', className)}>
      <p>
        {footer('company')}
      </p>
      <nav aria-label={t('nav')} className="flex flex-wrap justify-center gap-x-4 gap-y-1">
        <Link href="/legal" className={link}>{t('center')}</Link>
        <Link href="/terms" className={link}>{t('terms')}</Link>
        <Link href="/privacy" className={link}>{t('privacy')}</Link>
        <Link href="/cookies" className={link}>{t('cookies')}</Link>
        <Link href="/legal/community-standards" className={link}>{t('community')}</Link>
        <Link href="/legal/business-services-agreement" className={link}>{t('business')}</Link>
        <Link href="/legal/legal-contact-notices" className={link}>{t('contact')}</Link>
        <Link href="/support" className={link}>{footer('support')}</Link>
        <Link href="/refunds" className={link}>{footer('refunds')}</Link>
      </nav>
    </footer>
  );
}
