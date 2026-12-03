import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import styles from './landing-lp.module.css';

/**
 * LP-02: customer-first entry points under the hero. Every link goes to an EXISTING authorized route (customer sign-up and
 * sign-in under /loyalty, business registration and sign-in at /signup and /login); no new authentication page exists.
 */
export async function HeroEntry() {
  const t = await getTranslations('landing.lp.entry');
  return (
    <div className={styles.entry} data-testid="hero-entry">
      <div className={styles.entryGroup} role="group" aria-label={t('customers')}>
        <span className={styles.entryLabel}>{t('customers')}</span>
        <Link href="/loyalty/signup" className={`${styles.btn} ${styles.btnPrimary}`}>
          {t('customerSignup')}
        </Link>
        <Link href="/loyalty/login" className={`${styles.btn} ${styles.btnGhost}`}>
          {t('customerLogin')}
        </Link>
      </div>
      <div className={styles.entryGroup} role="group" aria-label={t('businesses')}>
        <span className={styles.entryLabel}>{t('businesses')}</span>
        <Link href="/signup?role=business" className={`${styles.btn} ${styles.btnGhost}`}>
          {t('businessSignup')}
        </Link>
        <Link href="/login?role=business" className={`${styles.btn} ${styles.btnGhost}`}>
          {t('businessLogin')}
        </Link>
      </div>
    </div>
  );
}
