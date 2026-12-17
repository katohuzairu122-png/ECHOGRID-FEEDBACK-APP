'use server';

import { revalidatePath } from 'next/cache';
import { ApiError } from '@/lib/api-error';
import { apiFetch } from '@/lib/api-client';
import { getActiveBusiness } from '@/lib/business';
import type { PublicProfileContent } from '@/lib/business-public-profile-types';
import { readProfileFieldErrors, type ProfileFieldError } from '@/lib/public-profile-errors';

export interface PublicProfileFormState {
  /** A stable code the screen translates; never raw server text. */
  errorCode?: 'NO_BUSINESS' | 'INVALID' | 'NOT_ALLOWED' | 'CONFLICT' | 'REVIEW_PENDING' | 'STATE_CONFLICT' | 'UNAVAILABLE' | 'FAILED';
  /** BDPN-FIX-03C: the exact fields the API refused and why (rule codes only; the rejected text is never returned). */
  fieldErrors?: ProfileFieldError[];
  done?: 'saved' | 'submitted' | 'withdrawn' | 'republished';
}

const BASE = '/business-profile';
const PATH = '/dashboard/profile/public';

function fail(error: unknown): PublicProfileFormState {
  if (error instanceof ApiError) {
    if (error.status === 404) return { errorCode: 'UNAVAILABLE' };
    if (error.status === 422 || error.status === 400) {
      const fieldErrors = readProfileFieldErrors(error.details);
      return fieldErrors.length > 0 ? { errorCode: 'INVALID', fieldErrors } : { errorCode: 'INVALID' };
    }
    if (error.status === 403) return { errorCode: 'NOT_ALLOWED' };
    if (error.status === 409) {
      // Only a stale version means "reload and try again"; the other refusals must not tell the person to retry what cannot succeed.
      if (error.code === 'PROFILE_VERSION_CONFLICT') return { errorCode: 'CONFLICT' };
      if (error.code === 'PROFILE_REVIEW_PENDING') return { errorCode: 'REVIEW_PENDING' };
      return { errorCode: 'STATE_CONFLICT' };
    }
  }
  return { errorCode: 'FAILED' };
}

function parseContent(raw: FormDataEntryValue | null): PublicProfileContent | null {
  if (typeof raw !== 'string' || raw.length > 60_000) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return null;
    const v = value as Partial<PublicProfileContent>;
    if (!Array.isArray(v.translations) || !Array.isArray(v.locations)) return null;
    return v as PublicProfileContent;
  } catch {
    return null;
  }
}

/**
 * The one action for the public-listing screen. `intent`: save | saveSubmit | withdraw | republish. Every call is authorized by the API
 * (business-wide access plus profile:edit / profile:submit); this only forwards the person's input for the ACTIVE business, never an id from the form.
 * `saveSubmit` is the explicit opt-in: it saves the draft and submits it for review. Nothing is public until a reviewer approves it.
 */
export async function businessPublicProfileAction(_prev: PublicProfileFormState, formData: FormData): Promise<PublicProfileFormState> {
  const business = await getActiveBusiness();
  if (!business) return { errorCode: 'NO_BUSINESS' };
  const intent = String(formData.get('intent') ?? '');
  const versionRaw = Number(formData.get('version'));
  const expectedVersion = Number.isInteger(versionRaw) && versionRaw >= 0 ? versionRaw : undefined;
  const opts = { businessId: business.id };
  try {
    if (intent === 'save' || intent === 'saveSubmit') {
      const content = parseContent(formData.get('content'));
      if (!content) return { errorCode: 'INVALID' };
      const saved = await apiFetch<{ revisionId: string }>(`${BASE}/draft`, {
        ...opts,
        method: 'PUT',
        body: JSON.stringify({ ...content, ...(expectedVersion === undefined ? {} : { expectedVersion }) }),
      });
      if (intent === 'saveSubmit') {
        await apiFetch(`${BASE}/submit`, { ...opts, method: 'POST', body: JSON.stringify({ revisionId: saved.revisionId }) });
        revalidatePath(PATH);
        return { done: 'submitted' };
      }
      revalidatePath(PATH);
      return { done: 'saved' };
    }
    if (intent === 'withdraw' || intent === 'republish') {
      await apiFetch(`${BASE}/${intent}`, { ...opts, method: 'POST', body: JSON.stringify(expectedVersion === undefined ? {} : { expectedVersion }) });
      revalidatePath(PATH);
      return { done: intent === 'withdraw' ? 'withdrawn' : 'republished' };
    }
    return { errorCode: 'FAILED' };
  } catch (error) {
    return fail(error);
  }
}
