'use server';

import { revalidatePath } from 'next/cache';
import { customerApiFetch } from '@/lib/customer-api-client';
import { ApiError } from '@/lib/api-error';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { IMAGE_TYPES, POST_KINDS, REPORT_REASONS } from '@/lib/community-social-constants';

/**
 * COM-LIVE web writes. Every action accepts ONLY the fields it names (anything else, including a forged customer id, is refused before any request),
 * and the customer always comes from the session. The API owns every rule; a 404 means the control is off.
 */
export type SocialState = { ok?: true; error?: 'invalid' | 'unavailable' | 'off' | 'rate' | 'verify' | 'closed' | 'terms' | 'screening'; handle?: string; published?: true };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HANDLE = /^[A-Za-z0-9_-]{22}$/;
const BASE = '/loyalty/dashboard/community';
const LOCALES = ['en', 'es', 'fr', 'ar'] as const;

function only(form: FormData, allowed: string[]): boolean {
  const keys = [...form.keys()];
  return keys.every((k) => allowed.includes(k) || k.startsWith('$ACTION_')) && new Set(keys).size === keys.length;
}
function fail(error: unknown): SocialState {
  rethrowControlFlow(error);
  if (error instanceof ApiError) {
    // D5: a member who has not accepted a material terms version must accept it on the Community page (nothing else is blocked).
    if (error.code === 'COMMUNITY_TERMS_ACCEPTANCE_REQUIRED') return { error: 'terms' };
    if (error.status === 404) return { error: 'off' };
    if (error.status === 429) return { error: 'rate' };
    if (error.code === 'PHONE_VERIFICATION_REQUIRED') return { error: 'verify' };
    if (error.code === 'EDIT_WINDOW_CLOSED') return { error: 'closed' };
    if (error.status === 400 || error.status === 409) return { error: 'invalid' };
  }
  return { error: 'unavailable' };
}
async function call(path: string, method: string, body: unknown | null, revalidate: string = `${BASE}/people`): Promise<SocialState> {
  try {
    await customerApiFetch(path, { method, ...(body === null ? {} : { body: JSON.stringify(body) }) }, revalidate);
    revalidatePath(revalidate);
    return { ok: true };
  } catch (error) { return fail(error); }
}

export async function saveProfileAction(_p: SocialState, form: FormData): Promise<SocialState> {
  if (!only(form, ['displayName', 'bio', 'discoverable'])) return { error: 'invalid' };
  const displayName = String(form.get('displayName') ?? '').trim();
  const bio = String(form.get('bio') ?? '').trim();
  if (displayName.length < 1 || displayName.length > 60 || bio.length > 300) return { error: 'invalid' };
  return call('/community/social/profile', 'PUT', { displayName, bio: bio || null, discoverable: form.get('discoverable') === 'on' });
}
export async function followAction(_p: SocialState, form: FormData): Promise<SocialState> {
  const id = String(form.get('id') ?? '');
  if (!only(form, ['id', 'follow']) || !UUID.test(id)) return { error: 'invalid' };
  return call(`/community/social/follows/${id}`, form.get('follow') === 'yes' ? 'PUT' : 'DELETE', null);
}
export async function blockAction(_p: SocialState, form: FormData): Promise<SocialState> {
  const id = String(form.get('id') ?? '');
  if (!only(form, ['id', 'block']) || !UUID.test(id)) return { error: 'invalid' };
  return call(`/community/social/blocks/${id}`, form.get('block') === 'yes' ? 'PUT' : 'DELETE', null, `${BASE}/feed`);
}

export async function createPostAction(_p: SocialState, form: FormData): Promise<SocialState> {
  if (!only(form, ['kind', 'body', 'contentLocale', 'image'])) return { error: 'invalid' };
  const kind = String(form.get('kind') ?? ''); const body = String(form.get('body') ?? '').trim(); const contentLocale = String(form.get('contentLocale') ?? '');
  if (!(POST_KINDS as readonly string[]).includes(kind) || !(LOCALES as readonly string[]).includes(contentLocale) || body.length < 1 || body.length > 2000 || /[<>]/.test(body)) return { error: 'invalid' };
  const image = form.get('image');
  if (image instanceof File && image.size > 0 && (!(IMAGE_TYPES as readonly string[]).includes(image.type) || image.size > 3 * 1024 * 1024)) return { error: 'invalid' };
  let handle: string;
  let published = false;
  try {
    const created = await customerApiFetch<{ handle?: unknown; state?: unknown }>('/community/posts', { method: 'POST', body: JSON.stringify({ kind, body, contentLocale }) }, `${BASE}/people/compose`);
    if (typeof created?.handle !== 'string' || !HANDLE.test(created.handle)) return { error: 'unavailable' };
    handle = created.handle;
    published = created.state === 'published';
  } catch (error) {
    // The authoritative customer-post API returns 422 for corrections or
    // blocks. Never imply a server-side rules rejection was a network fault.
    if (error instanceof ApiError && error.status === 422 && error.code === 'COMMUNITY_POST_SCREENING') return { error: 'screening' };
    return fail(error);
  }
  if (image instanceof File && image.size > 0) {
    try {
      await customerApiFetch(`/community/media/posts/${handle}`, { method: 'PUT', body: new Uint8Array(await image.arrayBuffer()), headers: { 'Content-Type': image.type } }, `${BASE}/people/compose`);
    } catch (error) {
      const f = fail(error);
      revalidatePath(`${BASE}/people/mine`);
      return { ...f, handle }; // Text already exists; recover the image from My Posts without creating a duplicate.
    }
  }
  revalidatePath(`${BASE}/people/compose`);
  return { ok: true, handle, ...(published ? { published: true as const } : {}) };
}

/** Existing post media endpoint rechecks session ownership and moderation. */
export async function replacePostImageAction(_p: SocialState, form: FormData): Promise<SocialState> {
  const handle = String(form.get('handle') ?? '');
  const image = form.get('image');
  if (!only(form, ['handle', 'image']) || !HANDLE.test(handle) ||
      !(image instanceof File) || image.size < 1 || image.size > 3 * 1024 * 1024 ||
      !(IMAGE_TYPES as readonly string[]).includes(image.type)) return { error: 'invalid' };
  try {
    await customerApiFetch(`/community/media/posts/${handle}`, {
      method: 'PUT', body: new Uint8Array(await image.arrayBuffer()), headers: { 'Content-Type': image.type },
    }, `${BASE}/people/mine`);
    revalidatePath(`${BASE}/people/mine`);
    revalidatePath(`${BASE}/feed`);
    return { ok: true };
  } catch (error) { return fail(error); }
}
export async function removePostImageAction(_p: SocialState, form: FormData): Promise<SocialState> {
  const handle = String(form.get('handle') ?? '');
  if (!only(form, ['handle']) || !HANDLE.test(handle)) return { error: 'invalid' };
  const result = await call(`/community/media/posts/${handle}`, 'DELETE', null, `${BASE}/people/mine`);
  if (result.ok) revalidatePath(`${BASE}/feed`);
  return result;
}

export async function likeAction(_p: SocialState, form: FormData): Promise<SocialState> {
  const handle = String(form.get('handle') ?? '');
  if (!only(form, ['handle', 'like']) || !HANDLE.test(handle)) return { error: 'invalid' };
  return call(`/community/interactions/posts/${handle}/like`, form.get('like') === 'yes' ? 'PUT' : 'DELETE', null, `${BASE}/feed`);
}
export async function reshareAction(_p: SocialState, form: FormData): Promise<SocialState> {
  const handle = String(form.get('handle') ?? '');
  if (!only(form, ['handle', 'share']) || !HANDLE.test(handle)) return { error: 'invalid' };
  return call(`/community/interactions/posts/${handle}/share`, form.get('share') === 'yes' ? 'PUT' : 'DELETE', null, `${BASE}/feed`);
}
export async function commentAction(_p: SocialState, form: FormData): Promise<SocialState> {
  const handle = String(form.get('handle') ?? ''); const body = String(form.get('body') ?? '').trim();
  if (!only(form, ['handle', 'body']) || !HANDLE.test(handle) || body.length < 1 || body.length > 1000 || /[<>]/.test(body)) return { error: 'invalid' };
  const result = await call(`/community/interactions/posts/${handle}/comments`, 'POST', { body }, `${BASE}/feed`);
  if (result.ok) revalidatePath(`${BASE}/feed/comments/${handle}`);
  return result;
}
export async function reportAction(_p: SocialState, form: FormData): Promise<SocialState> {
  const handle = String(form.get('handle') ?? ''); const reasonCode = String(form.get('reasonCode') ?? '');
  const kind = form.has('kind') ? String(form.get('kind')) : 'post';
  if (!only(form, ['handle', 'reasonCode', 'kind']) || !HANDLE.test(handle) || !(REPORT_REASONS as readonly string[]).includes(reasonCode) || (kind !== 'post' && kind !== 'comment')) return { error: 'invalid' };
  return call('/community/interactions/reports', 'POST', { kind, handle, reasonCode }, `${BASE}/feed`);
}
/** Deletes (withdraws) the customer's OWN comment; the API refuses anyone else's. */
export async function deleteCommentAction(_p: SocialState, form: FormData): Promise<SocialState> {
  const handle = String(form.get('handle') ?? ''); const post = String(form.get('post') ?? '');
  if (!only(form, ['handle', 'post']) || !HANDLE.test(handle) || !HANDLE.test(post)) return { error: 'invalid' };
  return call(`/community/interactions/comments/${handle}`, 'DELETE', null, `${BASE}/feed/comments/${post}`);
}
/** E-5: edits the customer's OWN post. The 24-hour window is enforced by the server (the countdown on screen is informational); the published time is never changed. */
export async function editPostAction(_p: SocialState, form: FormData): Promise<SocialState> {
  const handle = String(form.get('handle') ?? '');
  const body = String(form.get('body') ?? '').trim();
  if (!only(form, ['handle', 'body']) || !HANDLE.test(handle) || body.length < 1 || body.length > 2000 || /[<>]/.test(body)) return { error: 'invalid' };
  return call(`/community/posts/${handle}`, 'PATCH', { body }, `${BASE}/people/mine`);
}
/** Withdraws the customer's OWN post (pending or published). */
export async function withdrawPostAction(_p: SocialState, form: FormData): Promise<SocialState> {
  const handle = String(form.get('handle') ?? '');
  if (!only(form, ['handle']) || !HANDLE.test(handle)) return { error: 'invalid' };
  return call(`/community/posts/${handle}`, 'DELETE', null, `${BASE}/people/mine`);
}

export async function markReadAction(_p: SocialState, form: FormData): Promise<SocialState> {
  const id = String(form.get('id') ?? '');
  if (!only(form, ['id']) || !UUID.test(id)) return { error: 'invalid' };
  return call(`/community/notifications/${id}/read`, 'POST', null, `${BASE}/people/notifications`);
}
export async function markAllReadAction(_p: SocialState, form: FormData): Promise<SocialState> {
  if (!only(form, [])) return { error: 'invalid' };
  return call('/community/notifications/read-all', 'POST', null, `${BASE}/people/notifications`);
}
export async function setNotificationPreferenceAction(_p: SocialState, form: FormData): Promise<SocialState> {
  const kind = String(form.get('kind') ?? '');
  if (!only(form, ['kind', 'enabled']) || !/^[a-z_]{3,30}$/.test(kind)) return { error: 'invalid' };
  return call(`/community/notifications/preferences/${kind}`, 'PUT', { enabled: form.get('enabled') === 'yes' }, `${BASE}/people/notifications`);
}
export async function shareJourneyAction(_p: SocialState, form: FormData): Promise<SocialState> {
  const id = String(form.get('id') ?? '');
  if (!only(form, ['id', 'share']) || !UUID.test(id)) return { error: 'invalid' };
  return call(`/community/journeys/awards/${id}/share`, form.get('share') === 'yes' ? 'PUT' : 'DELETE', null, `${BASE}/people/journeys`);
}
