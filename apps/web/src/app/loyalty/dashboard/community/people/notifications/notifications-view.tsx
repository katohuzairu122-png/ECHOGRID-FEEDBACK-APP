import { useFormatter, useTranslations } from 'next-intl';
import type { Loaded, NotificationItem, NotificationPref } from '@/lib/community-social';
import { MarkAllReadButton, MarkReadButton, PreferenceToggle } from '../social-forms';
import styles from '../social.module.css';

const KINDS = ['new_follower', 'post_like', 'post_comment', 'comment_reply', 'review_response', 'moderation_outcome'];

export function NotificationsView({ list, prefs }: { list: Loaded<{ items: NotificationItem[] }>; prefs: Loaded<NotificationPref[]> }) {
  const t = useTranslations('loyalty.customer.community.social.notifications');
  const format = useFormatter();
  const text = (n: NotificationItem) => {
    const kind = KINDS.includes(n.kind) ? n.kind : null;
    if (!kind) return t('unknown');
    if (kind === 'moderation_outcome') return t('kinds.moderation_outcome', { subject: n.subjectKind ?? 'post', outcome: n.outcome ?? 'approved' });
    return t(`kinds.${kind}`, { name: n.actorName ?? t('someone') });
  };
  return (
    <section className={styles.stack} aria-labelledby="notif-title">
      <header><h1 id="notif-title">{t('title')}</h1><p className={styles.muted}>{t('description')}</p></header>
      {list.status !== 'ready' ? <p role="status" className={styles.muted}>{t('error')}</p> : list.data.items.length === 0 ? <p className={styles.muted}>{t('empty')}</p> : (
        <>
          <div className={styles.row}><MarkAllReadButton /></div>
          <ul className={styles.list} aria-label={t('listLabel')}>
            {list.data.items.map((n) => (
              <li key={n.id} className={`${styles.person} ${n.read ? '' : styles.unread}`}>
                <div><p>{text(n)}</p><time className={styles.muted} dateTime={n.createdAt}>{format.dateTime(new Date(n.createdAt), 'short')}</time>{n.read ? null : <span className="sr-only"> {t('unread')}</span>}</div>
                {n.read ? null : <MarkReadButton id={n.id} />}
              </li>
            ))}
          </ul>
        </>
      )}
      {prefs.status === 'ready' ? (
        <div className={styles.panel}>
          <h2>{t('preferences')}</h2><p className={styles.muted}>{t('preferencesHelp')}</p>
          <ul className={styles.list}>{prefs.data.filter((p) => KINDS.includes(p.kind)).map((p) => (
            <li key={p.kind} className={styles.person}><span>{t(`prefs.${p.kind}`)}</span><PreferenceToggle kind={p.kind} enabled={p.enabled} locked={p.locked} /></li>
          ))}</ul>
        </div>
      ) : null}
    </section>
  );
}
