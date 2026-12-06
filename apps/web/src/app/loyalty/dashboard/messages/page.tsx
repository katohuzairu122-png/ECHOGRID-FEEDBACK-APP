import Link from 'next/link';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { ConversationWithBusinessDto } from '@echo-grid-feedback/shared-types';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';
import { ApiError } from '@/lib/api-error';
import { customerApiFetch } from '@/lib/customer-api-client';
import { publicMediaUrl } from '@/lib/public-media';
import { MessagesLoadFailure } from '../[businessId]/messages/messages-load-failure';

const INBOX = '/loyalty/dashboard/messages';
const PAGE_SIZE = 50;
const MAX_OFFSET = 1_000_000;

export default async function CustomerInboxPage({
  searchParams,
}: {
  searchParams: Promise<{ offset?: string }>;
}) {
  const { offset: rawOffset } = await searchParams;
  const offset = typeof rawOffset === 'string' && /^\d{1,7}$/.test(rawOffset) &&
    Number(rawOffset) <= MAX_OFFSET ? Number(rawOffset) : 0;
  const [t, format] = await Promise.all([
    getTranslations('loyalty.customer.messages'),
    getFormatter(),
  ]);
  const pageHref = (nextOffset: number) => nextOffset ? `${INBOX}?offset=${nextOffset}` : INBOX;
  let content;
  try {
    const conversations = await customerApiFetch<ConversationWithBusinessDto[]>(
      `/messaging/me/conversations?limit=${PAGE_SIZE}&offset=${offset}`,
      { cache: 'no-store' },
      pageHref(offset),
    );
    content = (
      <>
        {conversations.length ? (
          <ul className="grid min-w-0 gap-3">
            {conversations.map(({ id, business, lastMessageAt, lastMessagePreview, unreadCount }) => {
              const logo = publicMediaUrl(business.logoAssetId);
              return (
                <li key={id} className="min-w-0">
                  <Link href={`/loyalty/dashboard/${encodeURIComponent(business.id)}/messages`} prefetch={false} className="block rounded-xl">
                    <Card className="transition-colors hover:border-brand-300">
                      <CardContent className="flex items-center gap-3 py-4">
                        <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-full bg-neutral-100 font-semibold text-neutral-700" aria-hidden="true">
                          {logo ? (
                            <img src={logo} alt="" width={40} height={40} loading="lazy" className="size-full object-contain" />
                          ) : <bdi>{Array.from(business.name.trim())[0] ?? '?'}</bdi>}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                            <p className="min-w-0 break-words font-semibold text-neutral-900"><bdi>{business.name}</bdi></p>
                            <time dateTime={lastMessageAt} className="text-xs text-neutral-600">
                              {format.dateTime(new Date(lastMessageAt), 'shortDateTime')}
                            </time>
                          </div>
                          <div className="mt-1 flex items-center justify-between gap-2">
                            <p dir="auto" className="min-w-0 truncate text-start text-sm text-neutral-600">
                              {lastMessagePreview || t('noPreview')}
                            </p>
                            {unreadCount > 0 && (
                              <Badge variant="accent" className="shrink-0">
                                {t('unreadCount', { count: unreadCount })}
                              </Badge>
                            )}
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <Card>
            <CardHeader>
              <CardTitle>{t('emptyTitle')}</CardTitle>
              <CardDescription>{t(offset ? 'emptyPage' : 'emptyDescription')}</CardDescription>
            </CardHeader>
          </Card>
        )}
        {(offset > 0 || (conversations.length === PAGE_SIZE && offset + PAGE_SIZE <= MAX_OFFSET)) && (
          <nav aria-label={t('inboxPages')} className="flex justify-between gap-4 text-sm">
            {offset > 0 ? <Link className="underline" href={pageHref(Math.max(0, offset - PAGE_SIZE))}>{t('newerConversations')}</Link> : <span />}
            {conversations.length === PAGE_SIZE && offset + PAGE_SIZE <= MAX_OFFSET && (
              <Link className="underline" href={pageHref(offset + PAGE_SIZE)}>{t('olderConversations')}</Link>
            )}
          </nav>
        )}
      </>
    );
  } catch (error) {
    if (error instanceof ApiError && error.status === 429) {
      content = <MessagesLoadFailure kind="rateLimited" retryAt={Date.now() + 60_000} />;
    } else if (error instanceof TypeError || (error instanceof ApiError && error.status >= 500)) {
      content = <MessagesLoadFailure kind="unavailable" />;
    } else {
      // Permission failures and session redirects must not masquerade as an empty inbox.
      throw error;
    }
  }
  return (
    <div className="flex min-w-0 max-w-3xl flex-col gap-5">
      <header>
        <h1 className="text-2xl font-semibold text-neutral-900">{t('title')}</h1>
        <p className="text-sm text-neutral-600">{t('inboxDescription')}</p>
      </header>
      {content}
    </div>
  );
}
