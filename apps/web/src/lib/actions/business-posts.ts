'use server';

import { revalidatePath } from 'next/cache';
import { ApiError, apiFetch } from '@/lib/api-client';
import { getActiveBusiness } from '@/lib/business';
import { parseBusinessPost } from '@/lib/business-posts';
import { publicationView, type PublicationView } from '@/lib/community-publication-view';
import { parseScreeningResult, type ScreeningPreviewState } from '@/lib/community-screening-view';

/**
 * BCOMM-03 server actions for My Posts. Each is a thin caller of the API, which re-checks the permission, the tenant and the publishing
 * control on every request; nothing here decides anything. The result is a stable message key (never raw server text), so the page can show
 * it in the business's language.
 */
export interface PostFormState {
  ok?: boolean;
  /** One of the keys under `businessCommunity.posts.errors`. */
  error?: 'closed' | 'forbidden' | 'invalid' | 'link' | 'conflict' | 'cap' | 'profile' | 'inactive' | 'image' | 'imageUnavailable' | 'failed'
    | 'correction' | 'unavailable' | 'editClosed';
  handle?: string;
  /** What the server did with a submission (COMMUNITY-SCREEN-WEB-01). Absent unless a post was submitted. The server's answer, never computed here. */
  outcome?: PublicationView | undefined;
  /** True when the text was saved even though a requested submission for review was refused (the error says why). */
  saved?: boolean;
}

const LOCALES = ['en', 'fr', 'es', 'ar'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const IMAGE_MAX_BYTES = 3 * 1024 * 1024;

export interface PostImageState { assetId?: string; error?: 'image' | 'imageUnavailable' | 'failed' }

/** Uploads one picture for a post. The API validates the real bytes (type, size, dimensions) and strips metadata; this only pre-checks the obvious. */
export async function uploadPostImageAction(formData: FormData): Promise<PostImageState> {
  const business = await getActiveBusiness();
  if (!business) return { error: 'failed' };
  const file = formData.get('file');
  if (!(file instanceof File) || file.size === 0 || file.size > IMAGE_MAX_BYTES || !IMAGE_TYPES.has(file.type)) return { error: 'image' };
  try {
    const asset = await apiFetch<{ id: string }>('/network/business-posts/images', {
      businessId: business.id, method: 'POST', body: new Uint8Array(await file.arrayBuffer()), headers: { 'Content-Type': file.type },
    });
    return { assetId: asset.id };
  } catch (error) {
    const key = errorKey(error);
    return { error: key === 'image' || key === 'imageUnavailable' ? key : key === 'closed' ? 'imageUnavailable' : 'failed' };
  }
}

export type PostLibraryImage = { id: string; width: number; height: number };
export type PostImageLibrary = { state: 'ready'; images: PostLibraryImage[] } | { state: 'unavailable' };

/** Read-only, on demand. Never accept a tenant or storage URL from the browser. */
export async function loadPostImageLibraryAction(): Promise<PostImageLibrary> {
  const business = await getActiveBusiness();
  if (!business) return { state: 'unavailable' };
  try {
    const answer = await apiFetch<unknown>('/network/business-posts/images', { businessId: business.id });
    if (!Array.isArray(answer) || answer.length > 50) return { state: 'unavailable' };
    const images: PostLibraryImage[] = [];
    for (const item of answer) {
      if (!item || typeof item !== 'object') return { state: 'unavailable' };
      const { id, width, height } = item as Record<string, unknown>;
      if (typeof id !== 'string' || !UUID.test(id) || typeof width !== 'number' || !Number.isInteger(width) || width <= 0 ||
          typeof height !== 'number' || !Number.isInteger(height) || height <= 0) return { state: 'unavailable' };
      images.push({ id, width, height });
    }
    return { state: 'ready', images };
  } catch {
    return { state: 'unavailable' };
  }
}

function errorKey(error: unknown): NonNullable<PostFormState['error']> {
  if (!(error instanceof ApiError)) return 'failed';
  if (error.code === 'NETWORK_EDIT_WINDOW_CLOSED') return 'editClosed';
  if (error.code === 'NETWORK_CORRECTION_REQUIRED') return 'correction';
  if (error.code === 'NETWORK_BUSINESS_INACTIVE') return 'inactive';
  if (error.code === 'NETWORK_IMAGE_INVALID' || error.code === 'ASSET_INVALID' || error.code === 'ASSET_TOO_LARGE') return 'image';
  if (error.code === 'STORAGE_NOT_CONFIGURED' || error.code === 'STORAGE_FAILED') return 'imageUnavailable';
  if (error.code === 'NETWORK_PROFILE_REQUIRED' || error.code === 'NETWORK_PROFILE_NOT_PUBLISHED') return 'profile';
  if (error.code === 'NETWORK_LINK_DOMAIN') return 'link';
  if (error.code === 'NETWORK_DAILY_CAP' || error.status === 429) return 'cap';
  if (error.status === 503) return 'unavailable';
  if (error.status === 404) return 'closed';
  if (error.status === 403) return 'forbidden';
  if (error.status === 409) return 'conflict';
  if (error.status === 422 || error.status === 400) return 'invalid';
  return 'failed';
}

export async function savePostAction(_prev: PostFormState, formData: FormData): Promise<PostFormState> {
  const business = await getActiveBusiness();
  if (!business) return { error: 'failed' };
  const handle = String(formData.get('handle') ?? '');
  const submitAfter = formData.get('intent') === 'submit';
  const locale = String(formData.get('contentLocale') ?? 'en');
  const link = String(formData.get('linkUrl') ?? '').trim();
  const imageId = String(formData.get('imageAssetId') ?? '');
  const title = String(formData.get('title') ?? '').trim();
  const category = String(formData.get('category') ?? '');
  const body = {
    title: title === '' ? null : title,
    category: category === '' ? null : category,
    body: String(formData.get('body') ?? ''),
    linkUrl: link === '' ? null : link,
    contentLocale: LOCALES.includes(locale) ? locale : 'en',
    imageAssetId: UUID.test(imageId) ? imageId : null,
  };
  try {
    const saved = await apiFetch<{ handle: string }>(handle ? `/network/business-posts/${handle}/draft` : '/network/business-posts', {
      method: handle ? 'PUT' : 'POST', businessId: business.id, body: JSON.stringify(body),
    });
    revalidatePath('/dashboard/community/posts');
    if (submitAfter) {
      // Explicit "Save and submit for review": the draft is kept even when submission is refused (unpublished profile, inactive business),
      // and the error names the unmet requirement. Submission goes to PLATFORM MODERATION; it never publishes anything.
      try {
        const view = parseBusinessPost(await apiFetch<unknown>(`/network/business-posts/${saved.handle}/submit`, { method: 'POST', businessId: business.id }));
        return { ok: true, handle: saved.handle, outcome: view ? publicationView(view.stage, view.publication) : undefined };
      } catch (error) {
        return { error: errorKey(error), handle: saved.handle, saved: true };
      }
    }
    return { ok: true, handle: saved.handle };
  } catch (error) {
    return { error: errorKey(error) };
  }
}

async function simple(action: 'submit' | 'archive' | 'restore', formData: FormData): Promise<PostFormState> {
  const business = await getActiveBusiness();
  if (!business) return { error: 'failed' };
  const handle = String(formData.get('handle') ?? '');
  try {
    const answer = await apiFetch<unknown>(`/network/business-posts/${handle}/${action}`, { method: 'POST', businessId: business.id });
    revalidatePath('/dashboard/community/posts');
    const view = action === 'submit' ? parseBusinessPost(answer) : null;
    return { ok: true, handle, outcome: view ? publicationView(view.stage, view.publication) : undefined };
  } catch (error) {
    return { error: errorKey(error) };
  }
}

export async function submitPostAction(_prev: PostFormState, formData: FormData): Promise<PostFormState> {
  return simple('submit', formData);
}

export async function archivePostAction(_prev: PostFormState, formData: FormData): Promise<PostFormState> {
  return simple('archive', formData);
}

export async function restorePostAction(_prev: PostFormState, formData: FormData): Promise<PostFormState> {
  return simple('restore', formData);
}

export interface ScreeningPreviewInput { title?: string | undefined; body: string; linkUrl: string; contentLocale: string; imageAssetId: string | null }

/**
 * COMMUNITY-SCREEN-01C: the live rules checklist. Read-only: the API re-evaluates the text on every call (stateless, nothing stored) and the browser
 * never supplies a verdict. A closed control (404) hides the panel; any other failure, a timeout or an unexpected answer is "unavailable" and is never
 * shown as a pass. It can neither submit nor publish; submission and manual platform approval are unchanged.
 */
export async function previewScreeningAction(input: ScreeningPreviewInput): Promise<ScreeningPreviewState> {
  const business = await getActiveBusiness();
  if (!business) return { state: 'closed' };
  const link = String(input.linkUrl ?? '').trim();
  const locale = LOCALES.includes(String(input.contentLocale)) ? String(input.contentLocale) : 'en';
  try {
    const answer = await apiFetch<unknown>('/network/business-posts/screening/preview', {
      method: 'POST', businessId: business.id, signal: AbortSignal.timeout(8000),
      body: JSON.stringify({
        title: input.title ? String(input.title).slice(0, 200) : null,
        body: String(input.body ?? '').slice(0, 10000), linkUrl: link === '' ? null : link.slice(0, 4096), contentLocale: locale,
        imageAssetId: input.imageAssetId && UUID.test(input.imageAssetId) ? input.imageAssetId : null,
      }),
    });
    const result = parseScreeningResult(answer);
    return result ? { state: 'ready', result } : { state: 'unavailable' };
  } catch (error) {
    // 404 = the control is closed; 403 = this role cannot use posts. Both hide the panel; everything else is a visible "unavailable".
    if (error instanceof ApiError && (error.status === 404 || error.status === 403)) return { state: 'closed' };
    return { state: 'unavailable' };
  }
}
