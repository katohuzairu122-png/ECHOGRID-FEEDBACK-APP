import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { getOwnPosts, getOwnProfile, getOwnPostMedia } from '@/lib/community-social';
import { WithdrawPostButton, OwnPostImageControls, EditOwnPost } from '../social-forms';
import { RichContent } from '@/components/rich-content/rich-content';
import styles from '../social.module.css';

const KNOWN = new Set(['pending', 'published', 'rejected', 'removed']);

/** Community > My posts: the customer's own posts with their review state; a post can be withdrawn. Never anyone else's. */
export default async function MyPostsPage() {
  const profile = await getOwnProfile();
  if (profile.status === 'off') notFound();
  const [t, posts, media] = await Promise.all([getTranslations('loyalty.customer.community.social'), getOwnPosts(), getOwnPostMedia()]);
  const pictures = media.status === 'ready' ? new Map(media.data.map((m) => [m.postHandle, m])) : new Map();
  return (
    <section className={styles.stack} aria-labelledby="mine-title">
      <header><h1 id="mine-title">{t('mine.title')}</h1><p>{t('mine.description')}</p></header>
      {media.status === 'unavailable' ? <p role="status" className={styles.muted}>{t('errors.unavailable')}</p> : null}
      {posts.status !== 'ready' ? <p role="status" className={styles.muted}>{t('mine.error')}</p>
        : posts.data.length === 0 ? <p className={styles.muted}>{t('mine.empty')}</p>
        : (
          <ul className={styles.list} aria-label={t('mine.title')}>
            {posts.data.map((p) => (
              <li key={p.handle} className={styles.panel}>
                <p className={styles.muted} data-testid="my-post-state">{KNOWN.has(p.state) ? t(`mine.states.${p.state}`) : p.state}</p>
                <RichContent body={p.body} />
                {(p.state === 'pending' || p.state === 'published') && media.status === 'ready' ? <OwnPostImageControls handle={p.handle} media={pictures.get(p.handle)} /> : null}
                {(p.state === 'pending' || p.state === 'published') && p.editableUntil && Date.parse(p.editableUntil) > Date.now() ? <EditOwnPost handle={p.handle} body={p.body} editableUntil={p.editableUntil} /> : null}
                {p.state === 'pending' || p.state === 'published' ? <WithdrawPostButton handle={p.handle} /> : null}
              </li>
            ))}
          </ul>
        )}
    </section>
  );
}
