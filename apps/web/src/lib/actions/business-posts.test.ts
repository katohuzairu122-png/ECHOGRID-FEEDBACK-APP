import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
const m = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock('@/lib/business', () => ({ getActiveBusiness: async () => ({ id: 'biz-1' }) }));
vi.mock('@/lib/api-client', () => {
  class ApiError extends Error { constructor(message: string, public status = 500, public code?: string) { super(message); } }
  return { ApiError, apiFetch: m.api };
});

import { ApiError } from '@/lib/api-client';
import { savePostAction, uploadPostImageAction, loadPostImageLibraryAction } from './business-posts';

const form = (intent: string, handle = '') => {
  const f = new FormData();
  f.set('body', 'Fresh croissants'); f.set('contentLocale', 'en'); f.set('intent', intent);
  if (handle) f.set('handle', handle);
  return f;
};

describe('savePostAction intents', () => {
  beforeEach(() => m.api.mockReset());

  it('"Save draft" only saves: it never calls submit', async () => {
    m.api.mockResolvedValueOnce({ handle: 'H' });
    expect(await savePostAction({}, form('draft'))).toEqual({ ok: true, handle: 'H' });
    expect(m.api).toHaveBeenCalledTimes(1);
    expect(String(m.api.mock.calls[0]![0])).not.toContain('/submit');
  });

  it('"Save and submit for review" saves, then submits for MODERATION (never publishes)', async () => {
    m.api.mockResolvedValueOnce({ handle: 'H' }).mockResolvedValueOnce({});
    expect(await savePostAction({}, form('submit'))).toEqual({ ok: true, handle: 'H' });
    expect(m.api.mock.calls.map((c) => String(c[0]))).toEqual(['/network/business-posts', '/network/business-posts/H/submit']);
  });

  it('keeps the draft and names the unmet requirement when submission is refused', async () => {
    m.api.mockResolvedValueOnce({ handle: 'H' }).mockRejectedValueOnce(new ApiError('x', 409, 'NETWORK_PROFILE_NOT_PUBLISHED'));
    expect(await savePostAction({}, form('submit'))).toEqual({ error: 'profile', handle: 'H', saved: true });
    m.api.mockReset();
    m.api.mockResolvedValueOnce({ handle: 'H' }).mockRejectedValueOnce(new ApiError('x', 409, 'NETWORK_BUSINESS_INACTIVE'));
    expect((await savePostAction({}, form('submit'))).error).toBe('inactive');
  });

  it('a second attempt edits the saved draft (PUT) instead of creating a duplicate', async () => {
    m.api.mockResolvedValueOnce({ handle: 'H' });
    await savePostAction({}, form('submit', 'H'));
    expect(m.api.mock.calls[0]![0]).toBe('/network/business-posts/H/draft');
    expect((m.api.mock.calls[0]![1] as { method: string }).method).toBe('PUT');
  });

  it('a failed save never reaches submit', async () => {
    m.api.mockRejectedValueOnce(new ApiError('x', 422, 'NETWORK_CONTENT_INVALID'));
    expect(await savePostAction({}, form('submit'))).toEqual({ error: 'invalid' });
    expect(m.api).toHaveBeenCalledTimes(1);
  });
});

describe('post image', () => {
  beforeEach(() => m.api.mockReset());
  const IMG = '3f2b8c1e-5d4a-4b7e-9c10-1a2b3c4d5e6f';
  const file = (type: string, size = 10) => { const f = new FormData(); const file = new File([new Uint8Array(size)], 'a', { type }); Object.defineProperty(file, 'arrayBuffer', { value: async () => new ArrayBuffer(size) }); f.set('file', file); return f; };

  it('sends the chosen picture id with the post, and nothing for a malformed id', async () => {
    m.api.mockResolvedValueOnce({ handle: 'H' });
    const f = form('draft'); f.set('imageAssetId', IMG);
    await savePostAction({}, f);
    expect(JSON.parse(m.api.mock.calls[0]![1].body)).toMatchObject({ imageAssetId: IMG });
    m.api.mockResolvedValueOnce({ handle: 'H' });
    const bad = form('draft'); bad.set('imageAssetId', 'not-a-uuid');
    await savePostAction({}, bad);
    expect(JSON.parse(m.api.mock.calls[1]![1].body)).toMatchObject({ imageAssetId: null });
  });

  it('maps an invalid-image refusal to its own message key', async () => {
    m.api.mockRejectedValueOnce(new ApiError('x', 422, 'NETWORK_IMAGE_INVALID'));
    expect(await savePostAction({}, form('draft'))).toEqual({ error: 'image' });
  });

  it('uploads raw bytes with the real type, and rejects an unsupported type or oversize file before calling the API', async () => {
    m.api.mockResolvedValueOnce({ id: IMG });
    expect(await uploadPostImageAction(file('image/png'))).toEqual({ assetId: IMG });
    expect(m.api.mock.calls[0]![0]).toBe('/network/business-posts/images');
    expect(m.api.mock.calls[0]![1].headers).toEqual({ 'Content-Type': 'image/png' });
    expect(await uploadPostImageAction(file('image/svg+xml'))).toEqual({ error: 'image' });
    expect(await uploadPostImageAction(file('image/png', 3 * 1024 * 1024 + 1))).toEqual({ error: 'image' });
    expect(m.api).toHaveBeenCalledTimes(1);
  });

  it('reports storage trouble as unavailable, not as a bad picture', async () => {
    m.api.mockRejectedValueOnce(new ApiError('x', 503, 'STORAGE_NOT_CONFIGURED'));
    expect(await uploadPostImageAction(file('image/png'))).toEqual({ error: 'imageUnavailable' });
  });
});


describe('business post image library', () => {
  beforeEach(() => m.api.mockReset());
  const id = '3f2b8c1e-5d4a-4b7e-9c10-1a2b3c4d5e6f';
  it('loads only the active business and projects image metadata', async () => {
    m.api.mockResolvedValueOnce([{ id, width: 640, height: 480, storageKey: 'private' }]);
    expect(await loadPostImageLibraryAction()).toEqual({ state: 'ready', images: [{ id, width: 640, height: 480 }] });
    expect(m.api).toHaveBeenCalledWith('/network/business-posts/images', { businessId: 'biz-1' });
  });
  it('distinguishes an empty library from a closed or malformed response', async () => {
    m.api.mockResolvedValueOnce([]);
    expect(await loadPostImageLibraryAction()).toEqual({ state: 'ready', images: [] });
    m.api.mockResolvedValueOnce([{ id: 'foreign-url', width: 640, height: 480 }]);
    expect(await loadPostImageLibraryAction()).toEqual({ state: 'unavailable' });
    m.api.mockRejectedValueOnce(new ApiError('closed', 404));
    expect(await loadPostImageLibraryAction()).toEqual({ state: 'unavailable' });
  });
});

describe('OPS-COR-01B restore and the closed editing period', () => {
  beforeEach(() => m.api.mockReset());
  it('restores through the API and maps NETWORK_EDIT_WINDOW_CLOSED to its own message key', async () => {
    const { restorePostAction } = await import('./business-posts');
    const fd = new FormData(); fd.set('handle', 'AbCdEfGhIjKlMnOpQrStUv');
    m.api.mockResolvedValueOnce({});
    expect(await restorePostAction({}, fd)).toMatchObject({ ok: true });
    expect(String(m.api.mock.calls[0]![0])).toBe('/network/business-posts/AbCdEfGhIjKlMnOpQrStUv/restore');
    m.api.mockRejectedValueOnce(new ApiError('closed', 409, 'NETWORK_EDIT_WINDOW_CLOSED'));
    expect(await restorePostAction({}, fd)).toEqual({ error: 'editClosed' });
  });
});
