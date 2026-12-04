import { getTranslations } from 'next-intl/server';
import styles from './landing-lp.module.css';

/**
 * LP-08: honest status. Only Points & Membership is described as available (to participating businesses); Community Feed, Badges,
 * Shuffle and Drops are shown as planned because their controls are off by default and nothing here activates them.
 */
const ITEMS = [
  { key: 'points', live: true },
  { key: 'feed', live: false },
  { key: 'badges', live: false },
  { key: 'shuffle', live: false },
  { key: 'drops', live: false },
] as const;

export async function CommunityPresentation() {
  const t = await getTranslations('landing.lp.community');
  return (
    <section id="community" className={`${styles.section} ${styles.surface}`} aria-labelledby="lp-community-title" data-testid="community-presentation">
      <div className={styles.heading}>
        <h2 id="lp-community-title">{t('title')}</h2>
        <p>{t('subtitle')}</p>
      </div>
      <div className={styles.communityGrid}>
        {ITEMS.map((i) => (
          <article key={i.key}>
            <span className={`${styles.status} ${i.live ? styles.statusLive : ''}`}>{i.live ? t('available') : t('planned')}</span>
            <h3>{t(`items.${i.key}.title`)}</h3>
            <p>{t(`items.${i.key}.body`)}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
