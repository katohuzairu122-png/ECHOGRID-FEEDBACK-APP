'use server';

import { customerApiFetch } from '@/lib/customer-api-client';
import { ApiError } from '@/lib/api-error';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { REPORT_REASONS, type ReportReason } from '@/lib/community-report';

export type ReportState = { ok?: true; error?: 'failed' | 'limit' | 'gone' | 'invalid' };
const HANDLE = /^[A-Za-z0-9_-]{22}$/;

/**
 * Report ONE published business post. Only the opaque post handle, one permitted reason and an optional short note are accepted; the reporter
 * comes from the session and is never sent to or shown to the business. The API answers generically (it never says whether the post was hidden
 * or whether anyone else reported it) and enforces the rate limit; nothing here decides an outcome.
 */
export async function reportPostAction(_previous: ReportState, form: FormData): Promise<ReportState> {
  const handle = String(form.get('handle') ?? '');
  const reason = String(form.get('reason') ?? '');
  const note = String(form.get('note') ?? '').trim().slice(0, 500);
  if (!HANDLE.test(handle) || !(REPORT_REASONS as readonly string[]).includes(reason)) return { error: 'invalid' };
  try {
    await customerApiFetch(`/network/reports/${handle}`, {
      method: 'POST', body: JSON.stringify({ reason: reason as ReportReason, ...(note ? { note } : {}) }),
    }, '/loyalty/dashboard/community/feed');
    return { ok: true };
  } catch (error) {
    rethrowControlFlow(error);
    if (error instanceof ApiError) {
      if (error.code === 'REPORT_RATE_LIMITED' || error.status === 429) return { error: 'limit' };
      if (error.status === 404) return { error: 'gone' };
    }
    return { error: 'failed' };
  }
}
