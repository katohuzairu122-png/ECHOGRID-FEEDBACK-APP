import Link from 'next/link';
import { useTranslations } from 'next-intl';

/**
 * ADMIN-UX-01J: the legal footer collapsed into one accessible disclosure. Every link of the shared AppFooter is kept (nothing legally required is removed);
 * only the presentation changes: one line until the section is opened.
 */
export function CompactLegalFooter() {
  const t = useTranslations('legal.footer');
  const footer = useTranslations('landing.marketing.footer');
  const link = 'inline-flex min-h-11 items-center px-1 underline-offset-2 hover:underline';
  return (
    <footer data-testid="compact-legal" className="px-4 py-2 text-xs text-[color:var(--ws-text-muted,#525252)]">
      <details>
        <summary className="inline-flex min-h-11 cursor-pointer items-center gap-2">
          <span>{footer('company')}</span>
          <span aria-hidden="true">·</span>
          <span className="font-medium underline underline-offset-2">{t('nav')}</span>
        </summary>
        <nav aria-label={t('nav')} className="flex flex-wrap gap-x-3 gap-y-0">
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
      </details>
    </footer>
  );
}
