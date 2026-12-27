import Link from 'next/link';
import { getFormatter, getTranslations } from 'next-intl/server';
import { OverviewPanel, WorkspaceState } from '@/components/workspace/overview-components';
import { UnfinishedTaskActions } from './unfinished-task-actions';
import { loadUnfinishedTasks, UNFINISHED_HREF } from '@/lib/unfinished-tasks';

/** GUIDED-UX-01D: unfinished (draft) work, read-only. Hidden when the caller may see none of the sources; an unreadable figure is shown as unavailable, never as zero. */
export async function UnfinishedTasksPanel({ businessId }: { businessId: string }) {
  const [t, tf, format, result] = await Promise.all([
    getTranslations('dashboard.overview.unfinished'), getTranslations('feedback.formWorkspace'), getFormatter(), loadUnfinishedTasks(businessId),
  ]);
  if (result.status === 'forbidden') return null;
  return (
    <OverviewPanel title={t('title')}>
      {result.status === 'unavailable' ? (
        <WorkspaceState>{t('unavailable')}</WorkspaceState>
      ) : result.tasks.length === 0 ? (
        <WorkspaceState>{t('empty')}</WorkspaceState>
      ) : (
        <ul className="flex flex-col gap-2" data-testid="unfinished-tasks">
          {result.tasks.map((task) => (
            <li key={task.workflow} className="flex flex-col gap-2">
              <Link href={UNFINISHED_HREF[task.workflow]} className="flex min-h-11 flex-col justify-center rounded-md border border-neutral-200 px-3 py-2 hover:bg-neutral-50">
                <span className="font-medium">{task.workflow === 'feedback_form' ? tf('title') : t(`workflows.${task.workflow}`)} · {t('draftCount', { count: task.count })}</span>
                {task.lastEditedAt ? <span className="text-xs text-neutral-600">{t('lastEdited', { date: format.dateTime(new Date(task.lastEditedAt), { dateStyle: 'medium' }) })}</span> : null}
              </Link>
              <UnfinishedTaskActions workflow={task.workflow} />
            </li>
          ))}
        </ul>
      )}
    </OverviewPanel>
  );
}
