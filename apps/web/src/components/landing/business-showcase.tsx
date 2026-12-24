import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { publicApiFetch } from '@/lib/public-api-client';
import { ShowcaseCarousel, type ShowcaseBusiness } from './showcase-carousel';
import styles from './landing-lp.module.css';

interface Directory {
  businesses: ShowcaseBusiness[];
  categories?: { key: string; name: string }[];
}

/**
 * LP-03 + LP-04: participating businesses from the EXISTING public directory (/public/businesses: active businesses that opted in with an
 * approved public profile; handle, name, category and city only) and category chips from the SAME taxonomy (only categories that actually appear).
 * Nothing is invented: an empty directory shows an empty state, an unavailable API an error state, and no counts are claimed.
 */
export async function BusinessShowcase() {
  const t = await getTranslations('landing.lp.showcase');
  let data: Directory | null = null;
  try {
    data = await publicApiFetch<Directory>('/public/businesses?limit=24');
  } catch {
    data = null;
  }
  const list = data?.businesses.slice(0, 24) ?? [];
  const categories = data?.categories ?? [];
  return (
    <section id="participating" className={`${styles.section} ${styles.surface}`} aria-labelledby="lp-showcase-title" data-testid="business-showcase">
      <div className={styles.heading}>
        <h2 id="lp-showcase-title">{t('title')}</h2>
        <p>{t('subtitle')}</p>
      </div>
      {categories.length > 0 && (
        <nav className={styles.chips} aria-label={t('categories')}>
          {categories.map((c) => (
            <Link key={c.key} href={`/loyalty/join?category=${encodeURIComponent(c.key)}`} className={styles.chip}>
              {c.name}
            </Link>
          ))}
        </nav>
      )}
      {data === null ? (
        <p className={styles.state} role="status">{t('error')}</p>
      ) : list.length === 0 ? (
        <p className={styles.state} role="status">{t('empty')}</p>
      ) : (
        <ShowcaseCarousel
          businesses={list}
          labels={{ region: t('region'), previous: t('previous'), next: t('next'), view: t('view') }}
        />
      )}
      <p className={styles.demoNote}>{t('note')}</p>
    </section>
  );
}
