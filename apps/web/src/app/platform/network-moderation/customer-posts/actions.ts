'use server';

import { revalidatePath } from 'next/cache';
import { apiFetch, ApiError } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { canModerate, moderationPath } from '../moderation';
import { customerPostsPath, isHandle, isReason, isUuid } from './model';

export interface CustomerPostState { notice?: string; error?: string }
const screen = `${moderationPath}/customer-posts`;

function failure(error: unknown): CustomerPostState {
  rethrowControlFlow(error);
  if (error instanceof ApiError) {
    if (error.status === 401 || error.status === 403) return { error: 'This session is not authorized for that action.' };
    if (error.status === 404) return { error: 'The item is unavailable or was already handled. Refresh the list.' };
    if (error.status === 409) return { error: 'The item changed or was already handled. Refresh the list before retrying.' };
    if (error.status === 422 || error.status === 400) return { error: error.message };
  }
  return { error: 'The action could not be confirmed. Check the list before retrying.' };
}

/** Approve or reject one pending revision. Rejection needs one approved reason; the API owns the rules and the audit record. */
export async function decideRevisionAction(_previous: CustomerPostState, form: FormData): Promise<CustomerPostState> {
  const operation = String(form.get('operation') ?? '');
  const revisionId = String(form.get('revisionId') ?? '');
  try {
    if (!canModerate(await getCurrentUser())) return { error: 'Platform administrator access is required.' };
    if (!isUuid(revisionId)) return { error: 'Invalid revision reference.' };
    let body: string;
    if (operation === 'approve') body = JSON.stringify({ approve: true });
    else if (operation === 'reject') {
      const reason = String(form.get('reason') ?? '');
      if (!isReason(reason)) return { error: 'Choose an approved reason.' };
      body = JSON.stringify({ approve: false, reasonCode: reason });
    } else return { error: 'Choose a supported action.' };
    await apiFetch(`${customerPostsPath}/revisions/${revisionId}/decision`, { method: 'POST', body });
    revalidatePath(screen);
    return { notice: operation === 'approve' ? 'Post approved and published.' : 'Post rejected; the author was notified.' };
  } catch (error) {
    return failure(error);
  }
}

/** Remove one published or pending customer post (a deliberate, confirmed action). */
export async function removePostAction(_previous: CustomerPostState, form: FormData): Promise<CustomerPostState> {
  const handle = String(form.get('handle') ?? '');
  try {
    if (!canModerate(await getCurrentUser())) return { error: 'Platform administrator access is required.' };
    if (!isHandle(handle)) return { error: 'Invalid post reference.' };
    if (form.get('confirm') !== 'on') return { error: 'Confirm the action for this post.' };
    await apiFetch(`${customerPostsPath}/posts/${handle}/remove`, { method: 'POST' });
    revalidatePath(screen);
    return { notice: 'Post removed; the author was notified.' };
  } catch (error) {
    return failure(error);
  }
}

/** Resolve one open report: dismiss it, or remove the reported content (confirmed). */
export async function resolveReportAction(_previous: CustomerPostState, form: FormData): Promise<CustomerPostState> {
  const action = String(form.get('operation') ?? '');
  const reportId = String(form.get('reportId') ?? '');
  try {
    if (!canModerate(await getCurrentUser())) return { error: 'Platform administrator access is required.' };
    if (!isUuid(reportId)) return { error: 'Invalid report reference.' };
    if (action !== 'remove' && action !== 'dismiss') return { error: 'Choose a supported action.' };
    if (action === 'remove' && form.get('confirm') !== 'on') return { error: 'Confirm the removal of the reported content.' };
    await apiFetch(`${customerPostsPath}/reports/${reportId}/resolution`, { method: 'POST', body: JSON.stringify({ action }) });
    revalidatePath(screen);
    return { notice: action === 'remove' ? 'Reported content removed.' : 'Report dismissed.' };
  } catch (error) {
    return failure(error);
  }
}
