import { useTranslations } from 'next-intl';
import type { JourneyItem, Loaded } from '@/lib/community-social';
import { JourneyToggle } from '../social-forms';
import styles from '../social.module.css';

export function JourneysView({ result }: { result: Loaded<JourneyItem[]> }) {
  const t = useTranslations('loyalty.customer.community.social.journeys');
  return (
    <section className={styles.stack} aria-labelledby="journeys-title">
      <header><h1 id="journeys-title">{t('title')}</h1><p>{t('description')}</p></header>
      {result.status !== 'ready' ? <p role="status" className={styles.muted}>{t('error')}</p> : result.data.length === 0 ? <p className={styles.muted}>{t('empty')}</p> : (
        <ul className={styles.list} aria-label={t('listLabel')}>
          {result.data.map((j) => (
            <li key={j.awardId} className={styles.person}>
              <div><strong>{j.name}</strong>{j.description ? <p className={styles.muted}>{j.description}</p> : null}</div>
              <JourneyToggle id={j.awardId} name={j.name} shared={j.shared} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
