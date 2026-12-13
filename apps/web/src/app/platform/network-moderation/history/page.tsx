import type {
  NetworkModerationHistoryAction,
  NetworkModerationHistoryPageDto,
} from '@echo-grid-feedback/shared-types';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { B2B_AUDIT_TIMESTAMP } from '@/app/platform/business-network/audit-timestamp';
import { ApiError, apiFetch } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { canModerate, moderationPath } from '../moderation';
import { isTemporaryReadFailure } from '../read-failure';
import { ModerationReadRetry } from '../read-retry';

const historyPath = `${moderationPath}/history`;
const actionLabels = {
  'network.post_draft_created': 'draftCreated',
  'network.post_draft_saved': 'draftSaved',
  'network.revision_submitted': 'revisionSubmitted',
  'network.revision_approved': 'revisionApproved',
  'network.post_published': 'postPublished',
  'network.revision_rejected': 'revisionRejected',
  'network.post_suspended': 'postSuspended',
  'network.post_lifted': 'suspensionLifted',
  'network.post_withdrawn': 'postWithdrawn',
  'network.post_pinned': 'postPinned',
  'network.post_unpinned': 'postUnpinned',
} as const satisfies Record<NetworkModerationHistoryAction, string>;

export default async function ModerationHistoryPage({
  searchParams,
}: {
  searchParams: Promise<{ cursor?: string | string[] }>;
}) {
  if (!canModerate(await getCurrentUser())) notFound();

  const { cursor } = await searchParams;
  let history: NetworkModerationHistoryPageDto | undefined;
  let retryable = false;
  if (!Array.isArray(cursor)) {
    try {
      const query = cursor === undefined ? '' : `?${new URLSearchParams({ cursor })}`;
      history = await apiFetch<NetworkModerationHistoryPageDto>(historyPath + query, {
        cache: 'no-store',
      });
    } catch (error) {
      rethrowControlFlow(error);
      if (error instanceof ApiError && [401, 403, 404].includes(error.status)) notFound();
      retryable = isTemporaryReadFailure(error);
    }
  }

  const [t, audit, status, format] = await Promise.all([
    getTranslations('platform.communityModeration'),
    getTranslations('platform.auditLog.filters'),
    getTranslations('b2b.moderation'),
    getFormatter(),
  ]);
  return (
    <section className="min-w-0 space-y-4">
      <Link className="underline" href={moderationPath}>
        {t('back')}
      </Link>
      <h1 className="text-xl font-semibold">{t('history')}</h1>
      {!history ? (
        <p role="alert">
          {t('historyError')}{' '}
          <Link className="underline" href={historyPath}>
            {t('returnLatest')}
          </Link>
          .{retryable && <ModerationReadRetry />}
        </p>
      ) : history.entries.length === 0 ? (
        <p>{t('historyEmpty')}</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-neutral-200">
          <table
            className="w-full text-start text-sm"
            aria-label={t('historyTable')}
          >
            <thead>
              <tr>
                {[t('timeUtc'), audit('actionLabel'), status('status'), t('postHandle'), t('moderatorId')].map((label) => (
                  <th key={label} scope="col" className="p-3 text-start">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {history.entries.map((entry, index) => (
                <tr key={index} className="border-t border-neutral-200">
                  <td className="whitespace-nowrap p-3">
                    <time dateTime={entry.occurredAt}>{format.dateTime(new Date(entry.occurredAt), B2B_AUDIT_TIMESTAMP)}</time>
                  </td>
                  <td className="p-3">{t(actionLabels[entry.action])}</td>
                  <td className="p-3 capitalize"><bdi dir="ltr">{entry.status.replaceAll('_', ' ')}</bdi></td>
                  <td className="p-3">
                    <code dir="ltr">{entry.postHandle ?? '—'}</code>
                  </td>
                  <td className="p-3">
                    <code dir="ltr">{entry.actorUserId ?? '—'}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {(cursor !== undefined || history?.nextCursor) && (
        <nav className="flex flex-wrap gap-4" aria-label={t('history')}>
          {cursor !== undefined && history && (
            <Link className="underline" href={historyPath}>
              {t('latest')}
            </Link>
          )}
          {history?.nextCursor && (
            <Link
              className="underline"
              href={`${historyPath}?${new URLSearchParams({ cursor: history.nextCursor })}`}
            >
              {t('older')}
            </Link>
          )}
        </nav>
      )}
    </section>
  );
}
