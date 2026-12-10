'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { apiFetch, ApiError } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import {
  LEGAL_ADMIN_LOCALES, LEGAL_ADMIN_PATH, LEGAL_JURISDICTION_PATTERN, canAdministerLegal, composeReviewReference,
  isCalendarDate, parseDocumentSlug, parseVersionId, validateDraft, type LegalAdminVersion, type LegalTranslationStatus,
} from '@/lib/legal/legal-admin';

/**
 * LEGAL-CENTER-01C server actions. Each re-checks the platform administrator (the layout alone is not trusted), validates
 * input, and forwards to the LC-01A API, which is the authority for lifecycle, separation of duties and publication rules.
 * No action publishes anything by itself: publication needs an approved version, an explicit confirmation and a valid date.
 */
export type LegalActionResult = { error?: string; notice?: string };

const field = (form: FormData, name: string) => String(form.get(name) ?? '');
const API = '/platform/legal';

function describe(error: unknown): LegalActionResult {
  rethrowControlFlow(error);
  if (error instanceof ApiError) {
    if (error.status === 401 || error.status === 403) return { error: 'This session is not authorized for that action.' };
    if (error.status === 404) return { error: 'The document or version was not found.' };
    if (error.status === 409 || error.status === 422 || error.status === 400) return { error: error.message };
  }
  return { error: 'The action could not be confirmed. Reload the page to see the current state before retrying.' };
}

async function authorized(): Promise<boolean> {
  return canAdministerLegal(await getCurrentUser());
}

async function post<T>(path: string, body?: unknown, method = 'POST') {
  return apiFetch<T>(`${API}${path}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}

const refresh = (id: string) => { revalidatePath(`${LEGAL_ADMIN_PATH}/versions/${id}`); revalidatePath(LEGAL_ADMIN_PATH); };

export async function createDraftAction(_prev: LegalActionResult, form: FormData): Promise<LegalActionResult> {
  const slug = parseDocumentSlug(field(form, 'slug'));
  const locale = LEGAL_ADMIN_LOCALES.find((l) => l === field(form, 'locale'));
  const jurisdiction = field(form, 'jurisdiction').trim().toUpperCase() || 'GLOBAL';
  const governing = field(form, 'governingLocale');
  if (!(await authorized())) return { error: 'Platform administrator access is required.' };
  if (!slug || !locale) return { error: 'Choose a document and a language.' };
  if (!LEGAL_JURISDICTION_PATTERN.test(jurisdiction)) return { error: 'Use GLOBAL or a region code such as GB, US-CA.' };
  const problems = validateDraft({ title: field(form, 'title'), body: field(form, 'body') });
  if (problems.length) return { error: problems[0]! };
  const governingLocale = governing ? LEGAL_ADMIN_LOCALES.find((l) => l === governing) : null;
  if (governing && !governingLocale) return { error: 'Choose a valid governing language.' };
  let id: string;
  try {
    id = (await post<LegalAdminVersion>('/versions', { slug, locale, jurisdiction, title: field(form, 'title').trim(), body: field(form, 'body'), governingLocale: governingLocale ?? null })).id;
  } catch (error) {
    return describe(error);
  }
  revalidatePath(LEGAL_ADMIN_PATH);
  redirect(`${LEGAL_ADMIN_PATH}/versions/${id}`);
}

export async function saveDraftAction(_prev: LegalActionResult, form: FormData): Promise<LegalActionResult> {
  const id = parseVersionId(field(form, 'id'));
  if (!(await authorized())) return { error: 'Platform administrator access is required.' };
  if (!id) return { error: 'Invalid version reference.' };
  const problems = validateDraft({ title: field(form, 'title'), body: field(form, 'body') });
  if (problems.length) return { error: problems[0]! };
  const governing = field(form, 'governingLocale');
  const governingLocale = governing ? LEGAL_ADMIN_LOCALES.find((l) => l === governing) : null;
  if (governing && !governingLocale) return { error: 'Choose a valid governing language.' };
  try {
    await post(`/versions/${id}`, { title: field(form, 'title').trim(), body: field(form, 'body'), governingLocale: governingLocale ?? null }, 'PATCH');
    refresh(id);
    return { notice: 'Draft saved. It is not visible to the public.' };
  } catch (error) {
    return describe(error);
  }
}

export async function submitAction(_prev: LegalActionResult, form: FormData): Promise<LegalActionResult> {
  const id = parseVersionId(field(form, 'id'));
  if (!(await authorized())) return { error: 'Platform administrator access is required.' };
  if (!id) return { error: 'Invalid version reference.' };
  try { await post(`/versions/${id}/submit`); refresh(id); return { notice: 'Submitted for legal review.' }; } catch (error) { return describe(error); }
}

export async function returnAction(_prev: LegalActionResult, form: FormData): Promise<LegalActionResult> {
  const id = parseVersionId(field(form, 'id'));
  const reason = field(form, 'reason').trim();
  if (!(await authorized())) return { error: 'Platform administrator access is required.' };
  if (!id) return { error: 'Invalid version reference.' };
  if (!reason || reason.length > 1000) return { error: 'Enter a reason of 1-1,000 characters for the author.' };
  try { await post(`/versions/${id}/return`, { reason }); refresh(id); return { notice: 'Returned to the author for correction.' }; } catch (error) { return describe(error); }
}

export async function approveAction(_prev: LegalActionResult, form: FormData): Promise<LegalActionResult> {
  const id = parseVersionId(field(form, 'id'));
  if (!(await authorized())) return { error: 'Platform administrator access is required.' };
  if (!id) return { error: 'Invalid version reference.' };
  if (form.get('confirm') !== 'on') return { error: 'Confirm that you reviewed this exact version before approving it.' };
  const versionNo = Number(field(form, 'versionNo'));
  const composed = composeReviewReference({
    reviewer: field(form, 'reviewer'), reference: field(form, 'reference'), jurisdictionReviewed: field(form, 'jurisdictionReviewed'),
    versionNo: Number.isInteger(versionNo) && versionNo > 0 ? versionNo : 0, reviewDate: field(form, 'reviewDate'),
    qualification: field(form, 'qualification'), verified: form.get('verified') === 'on',
  });
  if (composed.error) return { error: composed.error };
  try {
    await post(`/versions/${id}/approve`, { legalReviewReference: composed.value });
    refresh(id);
    return { notice: 'Internal approval recorded. This is not proof of independent legal-counsel review.' };
  } catch (error) { return describe(error); }
}

const TRANSLATION_STATUSES: LegalTranslationStatus[] = ['draft', 'in_review', 'approved'];
export async function translationStatusAction(_prev: LegalActionResult, form: FormData): Promise<LegalActionResult> {
  const id = parseVersionId(field(form, 'id'));
  const status = TRANSLATION_STATUSES.find((s) => s === field(form, 'status'));
  if (!(await authorized())) return { error: 'Platform administrator access is required.' };
  if (!id || !status) return { error: 'Choose a translation status.' };
  try { await post(`/versions/${id}/translation-status`, { status }); refresh(id); return { notice: 'Translation status recorded.' }; } catch (error) { return describe(error); }
}

export async function publishAction(_prev: LegalActionResult, form: FormData): Promise<LegalActionResult> {
  const id = parseVersionId(field(form, 'id'));
  const effectiveDate = field(form, 'effectiveDate').trim();
  if (!(await authorized())) return { error: 'Platform administrator access is required.' };
  if (!id) return { error: 'Invalid version reference.' };
  if (form.get('confirm') !== 'on') return { error: 'Tick the confirmation to publish this exact version.' };
  if (form.get('acknowledgeNoReference') === 'required' && form.get('noReference') !== 'on') {
    return { error: 'No external legal-review reference is recorded. Acknowledge this before publishing.' };
  }
  if (!isCalendarDate(effectiveDate)) return { error: 'Enter the effective date as a real calendar date.' };
  try { await post(`/versions/${id}/publish`, { effectiveDate }); refresh(id); return { notice: 'Published. The exact version is now public.' }; } catch (error) { return describe(error); }
}
