import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import styles from './landing-lp.module.css';

const KEYS = ['attract', 'retain', 'programmes', 'relationships', 'rewards', 'cashier', 'network', 'insight'] as const;

/**
 * LP-09: business-facing value presentation, structured after typical loyalty-network business pages (value cards, then a
 * clear call to action). It describes operational value only: no subscription pricing, plan table or payment requirement
 * for general features (COM-ACQ-01). Every call to action goes to an EXISTING route. Features that depend on controls or
 * approvals are described as "where available", never as live.
 */
export async function BusinessAcquisition() {
  const t = await getTranslations('landing.lp.acquisition');
  return (
    <section
      id="for-businesses"
      className={`${styles.lp} ${styles.section} ${styles.surface}`}
      aria-labelledby="lp-acq-title"
      data-testid="business-acquisition"
    >
      <div className={styles.heading}>
        <h2 id="lp-acq-title">{t('title')}</h2>
        <p>{t('subtitle')}</p>
      </div>
      <ul className={styles.acqGrid}>
        {KEYS.map((key) => (
          <li key={key} className={styles.acqCard}>
            <h3>{t(`items.${key}.title`)}</h3>
            <p>{t(`items.${key}.body`)}</p>
          </li>
        ))}
      </ul>
      <div className={styles.acqActions}>
        <Link href="/signup?role=business" className={`${styles.btn} ${styles.btnPrimary}`}>
          {t('register')}
        </Link>
        <Link href="/login?role=business" className={`${styles.btn} ${styles.btnGhost}`}>
          {t('login')}
        </Link>
      </div>
      <p className={styles.demoNote}>{t('note')}</p>
    </section>
  );
}
