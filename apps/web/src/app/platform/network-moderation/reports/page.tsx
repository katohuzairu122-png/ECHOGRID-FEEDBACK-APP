import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ApiError, apiFetch } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { canModerate, moderationPath } from '../moderation';
import { parseReportQueue } from '../triage';
import { ReportQueue } from './report-queue';

/** Reports on business posts (COMMUNITY-SCREEN-WEB-02). Reporter identity and post text are never shown. English only, like the rest of this console. */
export default async function ReportsPage() {
  if (!canModerate(await getCurrentUser())) notFound();
  let groups: ReturnType<typeof parseReportQueue> = null;
  try {
    groups = parseReportQueue(await apiFetch<unknown>(`${moderationPath}/reports`, { cache: 'no-store' }));
  } catch (error) {
    rethrowControlFlow(error);
    if (error instanceof ApiError && [401, 403, 404].includes(error.status)) notFound();
  }
  return (
    <div className="space-y-4">
      <Link className="underline" href={moderationPath}>Back to moderation</Link>
      <h1 className="text-2xl font-semibold">Reports on business posts</h1>
      <p className="text-sm">Urgent reports first, then oldest. Reporters are never identified and post text is not shown here.</p>
      {groups === null ? <p role="alert">The reports queue could not be loaded.</p> : <ReportQueue groups={groups} />}
    </div>
  );
}
