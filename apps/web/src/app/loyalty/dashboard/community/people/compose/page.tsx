import { composerStartLocale } from '@/lib/composer-language';
import { readCookieLocale } from '@/lib/customer-language';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { getOwnProfile } from '@/lib/community-social';
import { ComposeForm } from '../social-forms';
import styles from '../social.module.css';

export default async function ComposePage() {
  const profile = await getOwnProfile();
  if (profile.status === 'off') notFound();
  const [t, locale] = await Promise.all([getTranslations('loyalty.customer.community.social.compose'), getLocale()]);
  const hasProfile = profile.status === 'ready' && profile.data.displayName !== null && profile.data.discoverable;
  return (
    <section className={styles.stack} aria-labelledby="compose-title">
      <header><h1 id="compose-title">{t('pageTitle')}</h1><Link className={styles.button} href="/loyalty/dashboard/community/people/mine">{t('mine')}</Link></header>
      {hasProfile ? <ComposeForm locale={composerStartLocale(await readCookieLocale(), null, locale)} displayName={profile.status === 'ready' ? profile.data.displayName : null} /> : <p role="status" className={styles.muted}><Link href="/loyalty/dashboard/community/people">{t('needProfile')}</Link></p>}
    </section>
  );
}
