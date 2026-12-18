'use server';

import { revalidatePath } from 'next/cache';
import { INTENDED_UI_LOCALES } from '@echo-grid-feedback/shared-types';
import { apiFetch, ApiError } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { canAdministerLegal, parseDocumentSlug } from '@/lib/legal/legal-admin';

/** MASTER-03B/03D: translation-error reporting and handling. Reports are work items; no action here edits legal text, a version, an acceptance or a consent record. */
export type TranslationActionResult = { error?: string; notice?: string };
const field = (form: FormData, name: string) => String(form.get(name) ?? '');
const PAGE = '/platform/legal/localization';

function describe(error: unknown): TranslationActionResult {
  rethrowControlFlow(error);
  if (error instanceof ApiError) {
    if (error.status === 401 || error.status === 403) return { error: 'This session is not authorized for that action.' };
    if ([400, 409, 422].includes(error.status)) return { error: error.message };
  }
  return { error: 'The action could not be confirmed. Reload the page to see the current state before retrying.' };
}

export async function reportTranslationErrorAction(_prev: TranslationActionResult, form: FormData): Promise<TranslationActionResult> {
  if (!canAdministerLegal(await getCurrentUser())) return { error: 'Platform administrator access is required.' };
  const slug = parseDocumentSlug(field(form, 'slug'));
  const locale = INTENDED_UI_LOCALES.find((l) => l === field(form, 'locale'));
  const issue = field(form, 'issue').trim();
  const suggested = field(form, 'suggestedText').trim();
  const section = field(form, 'sectionNo').trim();
  if (!slug || !locale) return { error: 'Choose a document and a language.' };
  if (issue.length < 5 || issue.length > 1000) return { error: 'Describe the problem in 5 to 1000 characters.' };
  if (suggested.length > 1000) return { error: 'The suggested text is limited to 1000 characters.' };
  const sectionNo = section ? Number(section) : undefined;
  if (sectionNo !== undefined && (!Number.isInteger(sectionNo) || sectionNo < 1 || sectionNo > 99)) return { error: 'The section number must be between 1 and 99.' };
  try {
    await apiFetch('/platform/legal/translation-reports', { method: 'POST', body: JSON.stringify({ slug, locale, issue, ...(sectionNo ? { sectionNo } : {}), ...(suggested ? { suggestedText: suggested } : {}) }) });
  } catch (error) {
    return describe(error);
  }
  revalidatePath(PAGE);
  return { notice: 'Report recorded. It will be reviewed; the text is not changed by a report.' };
}

export async function decideTranslationReportAction(_prev: TranslationActionResult, form: FormData): Promise<TranslationActionResult> {
  if (!canAdministerLegal(await getCurrentUser())) return { error: 'Platform administrator access is required.' };
  const id = field(form, 'id');
  const to = (['accepted', 'rejected', 'resolved'] as const).find((s) => s === field(form, 'to'));
  const note = field(form, 'note').trim();
  if (!/^[0-9a-f-]{36}$/i.test(id) || !to) return { error: 'Choose a valid report and decision.' };
  if (note.length < 1 || note.length > 500) return { error: 'Add a note of up to 500 characters.' };
  try {
    await apiFetch(`/platform/legal/translation-reports/${id}/decision`, { method: 'POST', body: JSON.stringify({ to, note }) });
  } catch (error) {
    return describe(error);
  }
  revalidatePath(PAGE);
  return { notice: 'Decision recorded.' };
}
