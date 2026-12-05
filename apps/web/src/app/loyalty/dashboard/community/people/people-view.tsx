import { useTranslations } from 'next-intl';
import type { Loaded, OwnProfile, PersonDto } from '@/lib/community-social';
import { ProfileForm, PersonActions } from './social-forms';
import styles from './social.module.css';

type People = { items: PersonDto[]; nextCursor: string | null };

function PersonList({ result, label }: { result: Loaded<People>; label: string }) {
  const t = useTranslations('loyalty.customer.community.social.people');
  if (result.status !== 'ready') return <p role="status" className={styles.muted}>{t('error')}</p>;
  const items = result.data.items.filter((p) => !p.isSelf);
  if (items.length === 0) return <p className={styles.muted}>{t('empty')}</p>;
  return (
    <ul className={styles.list} aria-label={label}>
      {items.map((p) => (
        <li key={p.customerId} className={styles.person}>
          <div><strong>{p.displayName}</strong>{p.bio ? <p className={styles.muted}>{p.bio}</p> : null}</div>
          <PersonActions id={p.customerId} name={p.displayName} following={p.viewerFollows} />
        </li>
      ))}
    </ul>
  );
}

export function PeopleView({ profile, query, results, suggestions }: { profile: OwnProfile; query: string; results: Loaded<People> | null; suggestions: Loaded<People> }) {
  const t = useTranslations('loyalty.customer.community.social.people');
  return (
    <section className={styles.stack} aria-labelledby="people-title">
      <header><h1 id="people-title">{t('title')}</h1><p>{t('description')}</p></header>
      <ProfileForm displayName={profile.displayName ?? ''} bio={profile.bio ?? ''} discoverable={profile.discoverable} />
      {profile.displayName === null ? <p role="status" className={styles.muted}>{t('needProfile')}</p> : (
        <div className={styles.grid2}>
          <div className={styles.stack}>
            <form role="search" method="get" className={styles.panel}>
              <label className={styles.legend} htmlFor="people-q">{t('searchLabel')}</label>
              <div className={styles.row}><input id="people-q" name="q" defaultValue={query} className={styles.input} maxLength={60} /><button className={styles.button}>{t('search')}</button></div>
            </form>
            {results ? <PersonList result={results} label={t('resultsLabel')} /> : null}
          </div>
          <div className={styles.stack}><h2>{t('suggestions')}</h2><PersonList result={suggestions} label={t('suggestions')} /></div>
        </div>
      )}
    </section>
  );
}
