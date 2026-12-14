import { RichContent } from '@/components/rich-content/rich-content';
import { CATEGORY_ICON } from '@/components/rich-content/category-icons';
import { BusinessAvatar, VerifiedBadge } from '@/components/rich-content/business-avatar';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import type { CommunityFeedResult } from '@/lib/community-feed-types';
import styles from '../community-sections.module.css';
import social from '../people/social.module.css';
import { FeedRefreshButton } from './feed-refresh-button';
import { FollowButton } from './follow-button';
import { ReportPost } from './report-post';
import { PostLink } from './post-link';
import { PostImage } from './post-image';
import { PostActions } from '../people/social-forms';

const FEED_PATH = '/loyalty/dashboard/community/feed';

/** Only an https link is ever rendered as a link (re-validated at render, NETWORK-00 section 8). */
function safeHttpsHref(value: string | null): string | null {
  if (!value) return null;
  try {
    return new URL(value).protocol === 'https:' ? value : null;
  } catch {
    return null;
  }
}

export function CommunityFeedView({
  result,
  cursor = null,
  filter = 'all',
  followed = null,
  logoUrls,
}: {
  result: CommunityFeedResult;
  /** BCOMM-04: the current view. `following` shows only businesses the customer chose to follow. */
  filter?: 'all' | 'following';
  /** The customer's own followed business handles, or null when unknown (no follow control is then shown). */
  followed?: Set<string> | null;
  /** MEDIA-FINAL-01A: resolved public logo URL per business-post handle (only where public media is bound); absent = initials fallback. */
  logoUrls?: Record<string, string>;
  /** The cursor this page was loaded with (null on the first page); only used to offer a way back to the start. */
  cursor?: string | null;
}) {
  const t = useTranslations('loyalty.customer.community');
  const tr = useTranslations('loyalty.richEditor');
  const format = useFormatter();

  // Fixed account route and Feed-only return path. Never accept a client-supplied destination or verification flag.
  const returnPath = cursor && /^[A-Za-z0-9_-]{1,200}$/.test(cursor)
    ? `${FEED_PATH}?cursor=${encodeURIComponent(cursor)}` : FEED_PATH;
  const nextHref = (cursorValue: string) => `${FEED_PATH}?${filter === 'following' ? 'filter=following&' : ''}cursor=${encodeURIComponent(cursorValue)}`;
  const verificationHref = `/loyalty/dashboard/phone?next=${encodeURIComponent(returnPath)}`;

  return (
    <section className={styles.feed} aria-labelledby="community-feed-title">
      <header>
        <p className="sr-only">{t('feed.eyebrow')}</p>
        <h1 id="community-feed-title">{t('feed.title')}</h1>
        <p>{t('feed.description')}</p>
      </header>

      {result.status === 'ready' && (
        <nav aria-label={t('feed.filterLabel')} className={styles.feedActions}>
          <Link className={styles.action} href={FEED_PATH} aria-current={filter === 'all' ? 'page' : undefined}>{t('feed.filterAll')}</Link>
          <Link className={styles.action} href={`${FEED_PATH}?filter=following`} aria-current={filter === 'following' ? 'page' : undefined}>{t('feed.filterFollowing')}</Link>
        </nav>
      )}

      {(result.status === 'ready' || result.status === 'unavailable') && (
        <div className={styles.feedActions}>
          <FeedRefreshButton retry={result.status === 'unavailable'} />
          {cursor && (
            <Link className={styles.action} href={FEED_PATH}>
              {t('feed.latest')}
            </Link>
          )}
        </div>
      )}

      {result.status !== 'ready' ? (
        <div className={styles.state} role="status" data-state={result.status}>
          <p>{result.status === 'verification_required'
            ? t('feed.verificationRequired')
            : result.status === 'forbidden' ? t('feed.forbidden') : t('feed.error')}</p>
          {result.status === 'verification_required' && (
            <>
              <Link className={styles.action} href={verificationHref}>{t('feed.verifyPhone')}</Link>
              <Link className={styles.action} href="/loyalty/dashboard/community">{t('sections.points')}</Link>
            </>
          )}
        </div>
      ) : result.data.items.length === 0 ? (
        <div className={styles.state} data-state="empty">
          <h2>{filter === 'following' ? t('feed.followingEmpty.title') : t('feed.empty.title')}</h2>
          <p>{filter === 'following' ? t('feed.followingEmpty.body') : t('feed.empty.body')}</p>
        </div>
      ) : (
        <>
          <ul className={styles.feedList} aria-label={t('feed.listLabel')}>
            {result.data.items.map((item) => {
              const href = safeHttpsHref(item.linkUrl);
              return (
                <li key={item.handle}>
                  <article className={styles.card} lang={item.contentLocale}>
                    <div className={styles.cardMeta}>
                      <span className={styles.badge} data-class={item.contentClass}>
                        {item.contentClass === 'official'
                          ? t('feed.official')
                          : item.contentClass === 'customer_post'
                            ? (item.sharedByName ? t('social.post.sharedBy', { name: item.sharedByName, author: item.authorName ?? t('social.post.someone') }) : (item.authorName ?? t('social.post.someone')))
                            : (
                              // MEDIA-FINAL-01A: a business post is identified by the business's authoritative record: its logo (or the initials fallback), its name linked to its public profile, and the verified badge only while the platform verification is current.
                              <span className="inline-flex flex-wrap items-center gap-2" data-testid="feed-business-identity">
                                <BusinessAvatar name={item.businessName ?? t('feed.business')} logoUrl={logoUrls?.[item.handle] ?? null} size={28} alt={tr('logoAlt', { name: item.businessName ?? t('feed.business') })} />
                                {item.businessHandle ? <Link href={`/b/${item.businessHandle}`} className="underline underline-offset-2" aria-label={tr('profileLink', { name: item.businessName ?? t('feed.business') })}>{item.businessName ?? t('feed.business')}</Link> : (item.businessName ?? t('feed.business'))}
                                {item.businessVerified ? <VerifiedBadge label={tr('verified')} hint={tr('verifiedHint')} /> : null}
                              </span>
                            )}
                      </span>
                      <time dateTime={item.publishedAt}>
                        {t('feed.publishedOn', {
                          date: format.dateTime(new Date(item.publishedAt), 'short'),
                        })}
                      </time>
                    </div>
                    {item.contentClass === 'official' ? (
                      <div className={styles.cardBody}>
                        {item.title ? <h3 className="text-lg font-semibold">{item.title}</h3> : null}
                        <RichContent body={item.body} mentions={item.mentions ?? []} />
                      </div>
                    ) : (
                      <div className={styles.cardBody}>
                        {item.contentClass === 'business_post' && item.category ? (
                          <p className="text-xs font-medium" data-testid="feed-category" data-category={item.category}>
                            <span aria-hidden="true">{CATEGORY_ICON[item.category]} </span>{tr(`categories.${item.category}`)}
                          </p>
                        ) : null}
                        {item.contentClass === 'business_post' && item.title ? <h3 className="text-lg font-semibold">{item.title}</h3> : null}
                        <RichContent body={item.body} />
                      </div>
                    )}
                    {item.contentClass === 'official' && item.officialMedia && (item.officialMedia.contentType === 'video/mp4'
                      ? <video src={`/api/official-media/${item.officialMedia.id}`} controls playsInline preload="none" className={styles.cardImage} aria-label="Official video clip" />
                      : <img src={`/api/official-media/${item.officialMedia.id}`} alt="Official post attachment" className={styles.cardImage} loading="lazy" />)}
                    {item.contentClass === 'business_post' && item.imageHandle ? (
                      <PostImage handle={item.imageHandle} className={styles.cardImage} alt={t('social.post.imageAlt', { name: item.businessName ?? t('feed.business') })} />
                    ) : null}
                    {item.contentClass === 'customer_post' ? (
                      <>
                        {item.mediaHandle ? <img src={`/api/community-media/${item.mediaHandle}`} alt={t('social.post.imageAlt', { name: item.authorName ?? t('social.post.someone') })} className={social.media} loading="lazy" /> : null}
                        <PostActions handle={item.handle} liked={item.viewerLiked === true} likeCount={item.likeCount ?? 0} commentCount={item.commentCount ?? 0} shareCount={item.shareCount ?? 0} shared={item.viewerShared === true}
                          authorId={item.authorId ?? null} authorName={item.authorName ?? t('social.post.someone')} />
                      </>
                    ) : null}
                    {item.contentClass === 'business_post' && item.businessHandle && followed ? (
                      <FollowButton handle={item.businessHandle} following={followed.has(item.businessHandle)} name={item.businessName ?? t('feed.business')} />
                    ) : null}
                    {item.contentClass === 'business_post' ? <ReportPost handle={item.handle} /> : null}
                    {href && <PostLink className={styles.cardLink} href={href} handle={item.handle} businessPost={item.contentClass === 'business_post'} />}
                  </article>
                </li>
              );
            })}
          </ul>
          {result.data.nextCursor && (
            <Link
              className={styles.action}
              href={nextHref(result.data.nextCursor)}
            >
              {t('feed.loadMore')}
            </Link>
          )}
        </>
      )}
    </section>
  );
}
