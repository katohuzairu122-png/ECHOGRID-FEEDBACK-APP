import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ApiError, apiFetch } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { canModerate, moderationPath, type PendingRevision } from './moderation';
import { ModerationWorkspace } from './workspace';
import { copy as customerPostCopy } from './customer-posts/copy';
import { isTemporaryReadFailure } from './read-failure';
import { ModerationReadRetry } from './read-retry';

export default async function NetworkModerationPage() {
  if (!canModerate(await getCurrentUser())) notFound();
  let queue: PendingRevision[] | undefined;
  try {
    queue = await apiFetch<PendingRevision[]>(`${moderationPath}/queue`, { cache: 'no-store' });
  } catch (error) {
    rethrowControlFlow(error);
    if (error instanceof ApiError && [401, 403, 404].includes(error.status)) notFound();
    if (!isTemporaryReadFailure(error)) throw error;
  }
  const [t, nav] = await Promise.all([
    getTranslations('platform.communityModeration'),
    getTranslations('platform.nav'),
  ]);
  return (
    <div className="space-y-4">
      <Link className="underline" href={`${moderationPath}/history`}>
        {t('history')}
      </Link>
      <Link className="underline" href={`${moderationPath}/publishing`}>
        Official publishing
      </Link>
      <nav aria-label={t('sections')} className="flex gap-4">
        <Link className="underline" href={`${moderationPath}/reports`}>{t('reports')}</Link>
        <Link className="underline" href={`${moderationPath}/appeals`}>{t('appeals')}</Link>
        <Link className="underline" href={`${moderationPath}/campaigns`}>{t('campaigns.link')}</Link>
        <Link className="underline" href={`${moderationPath}/customer-posts`}>{customerPostCopy.title}</Link>
      </nav>
      {queue === undefined ? (
        <section className="space-y-4" aria-labelledby="queue-unavailable-title">
          <h1 className="text-2xl font-semibold">{nav('networkModeration')}</h1>
          <h2 id="queue-unavailable-title" className="text-lg font-semibold">
            {t('pending')}
          </h2>
          <p role="alert">{t('queueError')}</p>
          <ModerationReadRetry />
          <p>
            <Link className="underline" href={`${moderationPath}/drafts`}>
              {t('savedDrafts')}
            </Link>
          </p>
        </section>
      ) : (
        <ModerationWorkspace queue={queue} labels={{
          title: nav('networkModeration'),
          pending: t('pending'),
          savedDrafts: t('savedDrafts'),
        }} />
      )}
    </div>
  );
}
