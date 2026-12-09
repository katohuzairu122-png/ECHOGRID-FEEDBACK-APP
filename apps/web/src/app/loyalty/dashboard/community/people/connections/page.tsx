import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { getBlocked, getFollowing, getOwnProfile, safeCursor, type ConnectionDto, type Loaded } from '@/lib/community-social';
import { ConnectionButton } from '../social-forms';
import styles from '../social.module.css';

type Page = { items: ConnectionDto[]; nextCursor: string | null };
const PATH = '/loyalty/dashboard/community/people/connections';

/** Community > People > Following and blocked: end a follow or undo a block. Always the signed-in customer's own lists. */
export default async function ConnectionsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const profile = await getOwnProfile();
  if (profile.status === 'off') notFound();
  const sp = await searchParams;
  const [t, following, blocked] = await Promise.all([
    getTranslations('loyalty.customer.community.social'), getFollowing(safeCursor(sp.f)), getBlocked(safeCursor(sp.b)),
  ]);
  const anon = t('post.someone');
  const list = (result: Loaded<Page>, mode: 'follow' | 'block', empty: string, key: 'f' | 'b') => {
    if (result.status !== 'ready') return <p role="status" className={styles.muted}>{t('connections.error')}</p>;
    if (result.data.items.length === 0) return <p className={styles.muted}>{empty}</p>;
    const other = key === 'f' ? safeCursor(sp.b) : safeCursor(sp.f);
    return (
      <>
        <ul className={styles.list}>
          {result.data.items.map((p) => (
            <li key={p.customerId} className={styles.person}>
              <strong>{p.displayName ?? anon}</strong>
              <ConnectionButton id={p.customerId} mode={mode} name={p.displayName ?? anon} />
            </li>
          ))}
        </ul>
        {result.data.nextCursor ? <Link className={styles.button} href={`${PATH}?${key}=${result.data.nextCursor}${other ? `&${key === 'f' ? 'b' : 'f'}=${other}` : ''}`}>{t('people.more')}</Link> : null}
      </>
    );
  };
  return (
    <section className={styles.stack} aria-labelledby="connections-title">
      <header><h1 id="connections-title">{t('connections.title')}</h1><p>{t('connections.description')}</p></header>
      <div className={styles.grid2}>
        <div className={styles.stack}><h2>{t('connections.followingTitle')}</h2>{list(following, 'follow', t('connections.noFollowing'), 'f')}</div>
        <div className={styles.stack}><h2>{t('connections.blockedTitle')}</h2>{list(blocked, 'block', t('connections.noBlocked'), 'b')}</div>
      </div>
    </section>
  );
}
