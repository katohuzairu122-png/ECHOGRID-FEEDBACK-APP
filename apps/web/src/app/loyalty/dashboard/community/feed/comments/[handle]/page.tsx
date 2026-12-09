import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { getComments, safeCursor } from '@/lib/community-social';
import { CommentActions, CommentForm } from '../../../people/social-forms';
import styles from '../../../people/social.module.css';

const HANDLE = /^[A-Za-z0-9_-]{22}$/;

/** Community > Feed > Comments on one customer post. The API shows only comments this customer may see (blocks, withdrawn and removed ones are absent). */
export default async function CommentsPage({ params, searchParams }: { params: Promise<{ handle: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { handle } = await params;
  if (!HANDLE.test(handle)) notFound();
  const cursor = safeCursor((await searchParams).cursor);
  const [t, format, result] = await Promise.all([getTranslations('loyalty.customer.community.social'), getFormatter(), getComments(handle, cursor)]);
  if (result.status === 'off') notFound();
  return (
    <section className={styles.stack} aria-labelledby="comments-title">
      <header><h1 id="comments-title">{t('comments.title')}</h1><Link className={styles.button} href="/loyalty/dashboard/community/feed">{t('comments.back')}</Link></header>
      <CommentForm handle={handle} />
      {result.status !== 'ready' ? <p role="status" className={styles.muted}>{t('comments.error')}</p>
        : result.data.items.length === 0 ? <p className={styles.muted}>{t('comments.empty')}</p>
        : (
          <ul className={styles.list} aria-label={t('comments.title')}>
            {result.data.items.map((c) => (
              <li key={c.handle} className={styles.panel} data-testid="comment">
                <div className={styles.row}><strong>{c.authorName}</strong><time dateTime={c.createdAt} className={styles.muted}>{format.dateTime(new Date(c.createdAt), 'short')}</time></div>
                <p>{c.body}</p>
                <CommentActions post={handle} handle={c.handle} mine={c.mine} />
              </li>
            ))}
          </ul>
        )}
      {result.status === 'ready' && result.data.nextCursor ? <Link className={styles.button} href={`?cursor=${result.data.nextCursor}`}>{t('people.more')}</Link> : null}
    </section>
  );
}
