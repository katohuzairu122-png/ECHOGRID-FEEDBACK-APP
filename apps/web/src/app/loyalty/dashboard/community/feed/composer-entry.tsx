import Link from 'next/link';
import { useTranslations } from 'next-intl';
import social from '../people/social.module.css';

/**
 * MEDIA-02C: the Feed's own entry to writing a post, so a customer never has to find it through People. Shown only while the customer-post capability
 * exists (its own probe); an account that is not yet eligible reaches the same page, which explains what is missing. Reuses the existing "New post" label.
 */
export function ComposerEntry() {
  const t = useTranslations('loyalty.customer.community.sections');
  const social_t = useTranslations('loyalty.customer.community.social');
  return (
    <p className={social.row ?? undefined}>
      <Link href="/loyalty/dashboard/community/people/compose" className="underline">{t('compose')}</Link>
      {' · '}
      <Link href="/loyalty/dashboard/community/people/mine" className="underline">{social_t('mine.title')}</Link>
    </p>
  );
}
