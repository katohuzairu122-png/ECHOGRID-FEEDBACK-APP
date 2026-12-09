import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { getOwnPosts, getOwnProfile } from '@/lib/community-social';
import { WithdrawPostButton } from '../social-forms';
import styles from '../social.module.css';

const KNOWN = new Set(['pending', 'published', 'rejected', 'removed']);

/** Community > My posts: the customer's own posts with their review state; a post can be withdrawn. Never anyone else's. */
export default async function MyPostsPage() {
  const profile = await getOwnProfile();
  if (profile.status === 'off') notFound();
  const [t, posts] = await Promise.all([getTranslations('loyalty.customer.community.social'), getOwnPosts()]);
  return (
    <section className={styles.stack} aria-labelledby="mine-title">
      <header><h1 id="mine-title">{t('mine.title')}</h1><p>{t('mine.description')}</p></header>
      {posts.status !== 'ready' ? <p role="status" className={styles.muted}>{t('mine.error')}</p>
        : posts.data.length === 0 ? <p className={styles.muted}>{t('mine.empty')}</p>
        : (
          <ul className={styles.list} aria-label={t('mine.title')}>
            {posts.data.map((p) => (
              <li key={p.handle} className={styles.panel}>
                <p className={styles.muted} data-testid="my-post-state">{KNOWN.has(p.state) ? t(`mine.states.${p.state}`) : p.state}</p>
                <p>{p.body}</p>
                {p.state === 'pending' || p.state === 'published' ? <WithdrawPostButton handle={p.handle} /> : null}
              </li>
            ))}
          </ul>
        )}
    </section>
  );
}
