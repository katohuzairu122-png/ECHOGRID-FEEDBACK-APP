import 'server-only';
import { redirect } from 'next/navigation';
import { apiFetch, ApiError } from './api-client';

/** GUIDED-UX-01D: read-only counts of draft work that already exists server-side (no names, content or ids). */
export type UnfinishedWorkflow = 'survey' | 'loyalty_programme' | 'communication_campaign' | 'feedback_form';
export type UnfinishedTask = { workflow: UnfinishedWorkflow; count: number; lastEditedAt: string | null };
export type UnfinishedTasksResult = { status: 'ready'; tasks: UnfinishedTask[] } | { status: 'forbidden' } | { status: 'unavailable' };

/** Where each workflow's drafts are continued: the feature's own existing page. */
export const UNFINISHED_HREF: Record<UnfinishedWorkflow, string> = {
  survey: '/dashboard/surveys/my',
  loyalty_programme: '/dashboard/loyalty/programme',
  communication_campaign: '/dashboard/loyalty/communications',
  feedback_form: '/dashboard/feedback/forms',
};

export async function loadUnfinishedTasks(businessId: string): Promise<UnfinishedTasksResult> {
  try {
    const data = await apiFetch<{ tasks: UnfinishedTask[] }>('/guided/unfinished', { businessId, cache: 'no-store' });
    return { status: 'ready', tasks: data.tasks };
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) redirect('/login');
    return { status: error instanceof ApiError && error.status === 403 ? 'forbidden' : 'unavailable' };
  }
}
