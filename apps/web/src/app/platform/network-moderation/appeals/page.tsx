import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ApiError, apiFetch } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { canModerate, moderationPath } from '../moderation';
import { parseAppealQueue } from '../triage';
import { AppealQueue } from './appeal-queue';

/** Business appeals (COMMUNITY-SCREEN-WEB-02). Oldest first. The API enforces reviewer separation and the administrator requirement. */
export default async function AppealsPage() {
  if (!canModerate(await getCurrentUser())) notFound();
  let rows: ReturnType<typeof parseAppealQueue> = null;
  try {
    rows = parseAppealQueue(await apiFetch<unknown>(`${moderationPath}/appeals`, { cache: 'no-store' }));
  } catch (error) {
    rethrowControlFlow(error);
    if (error instanceof ApiError && [401, 403, 404].includes(error.status)) notFound();
  }
  const t = await getTranslations('platform.communityModeration');
  return (
    <div className="space-y-4">
      <Link className="underline" href={moderationPath}>{t('back')}</Link>
      <h1 className="text-2xl font-semibold">{t('appeals')}</h1>
      <p className="text-sm">The reviewer must not be the person who made the original decision; the server refuses a conflict.</p>
      {rows === null ? <p role="alert">{t('appealLoadError')}</p> : (
        <AppealQueue rows={rows} labels={{
          openAppeals: t('openAppeals'),
          noAppeals: t('noAppeals'),
          decideAppeal: t('decideAppeal'),
          decision: t('decision'),
          outcomes: { upheld: t('uphold'), overturned: t('overturn'), modified: t('modify') },
          decisionReason: t('decisionReason'),
          recordDecision: t('recordDecision'),
        }} />
      )}
    </div>
  );
}
