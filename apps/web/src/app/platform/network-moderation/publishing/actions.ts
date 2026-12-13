'use server';

import { revalidatePath } from 'next/cache';
import { apiFetch, ApiError } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { canUsePlatform, locales, moderationPath } from '../moderation';
import type { Finding, PublishApiResult } from './status';

const validHandle = /^[A-Za-z0-9_-]{22}$/;
export interface PublishingState {
  error?: string;
  handle?: string;
  saved?: boolean;
  submitted?: boolean;
  result?: PublishApiResult;
  findings?: Finding[];
  /** Server clock of the action, so the screen can show when this status was true. */
  at?: string;
}

/** Only the server decides whether something is published: the screen shows exactly what the API answered, never what it hoped for. */
export async function publishingAction(_previous: PublishingState, form: FormData): Promise<PublishingState> {
  const operation = String(form.get('operation') ?? '');
  const existing = String(form.get('handle') ?? '').trim();
  try {
    if (!canUsePlatform(await getCurrentUser())) return { error: 'Platform administrator access is required.' };
    const contentLocale = locales.find((l) => l === form.get('locale'));
    const title = String(form.get('title') ?? '').trim();
    const content = { title: title === '' ? null : title, body: String(form.get('body') ?? ''), contentLocale };
    if (!contentLocale) return { error: 'Choose a language.' };
    const at = new Date().toISOString();

    if (operation === 'preview') {
      const r = await apiFetch<{ outcome: string; findings: Finding[] }>(`${moderationPath}/preview`, { method: 'POST', body: JSON.stringify(content) });
      return { ...(existing ? { handle: existing } : {}), findings: r.findings, at };
    }
    if (operation !== 'save' && operation !== 'publish' && operation !== 'submit') return { error: 'Choose a supported action.' };
    if (existing && !validHandle.test(existing)) return { error: 'Invalid post reference.' };

    let handle = existing;
    if (handle) await apiFetch(`${moderationPath}/posts/${handle}/draft`, { method: 'PUT', body: JSON.stringify(content) });
    else handle = (await apiFetch<{ handle: string }>(`${moderationPath}/posts`, { method: 'POST', body: JSON.stringify(content) })).handle;
    revalidatePath(`${moderationPath}/publishing`);
    if (operation === 'save') return { handle, saved: true, at };
    if (operation === 'submit') {
      // Without direct publishing authority (or while the control is closed) the draft goes to the existing independent two-approver review.
      await apiFetch(`${moderationPath}/posts/${handle}/submit`, { method: 'POST' });
      revalidatePath(`${moderationPath}/publishing`);
      return { handle, submitted: true, at };
    }

    const result = await apiFetch<PublishApiResult & { screening?: { findings: Finding[] } }>(`${moderationPath}/posts/${handle}/publish`, { method: 'POST' });
    revalidatePath(`${moderationPath}/publishing`);
    return { handle, result, ...(result as { screening?: { findings: Finding[] } }).screening ? { findings: (result as { screening: { findings: Finding[] } }).screening.findings } : {}, at };
  } catch (error) {
    rethrowControlFlow(error);
    if (error instanceof ApiError) {
      if (error.status === 403 && /OFFICIAL_DIRECT_PUBLISHING_DISABLED/.test(`${error.message} ${(error as { code?: string }).code ?? ''}`)) return { error: 'Official direct publishing is not enabled. Your draft is saved; submit it for review.' };
      if (error.status === 401 || error.status === 403) return { error: 'This account does not hold the official publishing authority this action needs.' };
      if (error.status === 404) return { error: 'Official publishing is unavailable or the post was not found.' };
      if (error.status === 503) return { error: 'Screening could not be completed, so nothing was published. Try again shortly.' };
      if (error.status === 409) return { error: 'The post changed or its state does not allow this. Refresh the list and try again.' };
      if (error.status === 422 || error.status === 400) return { ...(existing ? { handle: existing } : {}), error: 'Not saved. Fix the content and try again.', findings: [{ code: /failed: ([a-z_]+)\./.exec(error.message)?.[1] ?? 'invalid', severity: 'correction', field: 'body' }] };
    }
    return { error: 'The action could not be confirmed. Check the list before retrying.' };
  }
}

export async function manageAction(_previous: { error?: string; notice?: string }, form: FormData): Promise<{ error?: string; notice?: string }> {
  const handle = String(form.get('handle') ?? '');
  const action = String(form.get('action') ?? '');
  if (!validHandle.test(handle) || !['archive', 'restore', 'withdraw', 'pin', 'unpin'].includes(action)) return { error: 'Choose a supported action.' };
  if (action === 'withdraw' && form.get('confirm') !== 'on') return { error: 'Confirm that withdrawal is permanent.' };
  try {
    if (!canUsePlatform(await getCurrentUser())) return { error: 'Platform administrator access is required.' };
    await apiFetch(`${moderationPath}/posts/${handle}/${action}`, { method: 'POST' });
    revalidatePath(`${moderationPath}/publishing`);
    return { notice: { archive: 'Archived. It is no longer in the Feed.', restore: 'Restored to the Feed.', withdraw: 'Withdrawn permanently.', pin: 'Pinned.', unpin: 'Unpinned.' }[action]! };
  } catch (error) {
    rethrowControlFlow(error);
    return { error: error instanceof ApiError && error.status === 409 ? 'That action does not fit the post’s current state.' : 'The action could not be confirmed. Refresh the list before retrying.' };
  }
}
