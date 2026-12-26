import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  followAction, blockAction, createPostAction, likeAction, commentAction, reportAction, deleteCommentAction, withdrawPostAction, editPostAction, reshareAction, markReadAction, setNotificationPreferenceAction, shareJourneyAction, saveProfileAction, replacePostImageAction, removePostImageAction,
} from './community-social';
import { customerApiFetch } from '@/lib/customer-api-client';
import { ApiError } from '@/lib/api-error';

vi.mock('@/lib/customer-api-client', () => ({ customerApiFetch: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
const fetcher = vi.mocked(customerApiFetch);
const ID = '11111111-1111-4111-8111-111111111111';
const HANDLE = 'abcdefghijklmnopqrstuv';
const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
beforeEach(() => vi.resetAllMocks());

describe('community screening outcomes shown to the author', () => {
  const draft = () => form({ kind: 'status', body: 'Fresh coffee at the cafe', contentLocale: 'en' });

  it('distinguishes a post published by automatic screening', async () => {
    fetcher.mockResolvedValue({ handle: HANDLE, state: 'published' });
    expect(await createPostAction({}, draft())).toEqual({ ok: true, handle: HANDLE, published: true });
  });

  it('reports a pending post without claiming it was published', async () => {
    fetcher.mockResolvedValue({ handle: HANDLE, state: 'pending' });
    expect(await createPostAction({}, draft())).toEqual({ ok: true, handle: HANDLE });
  });

  it('explains authoritative 422 screening corrections instead of reporting an outage', async () => {
    fetcher.mockRejectedValue(new ApiError('Correct your post', 422, 'COMMUNITY_POST_SCREENING'));
    expect(await createPostAction({}, draft())).toEqual({ error: 'screening' });
  });

  it('does not convert a real service outage into a screening correction', async () => {
    fetcher.mockRejectedValue(new ApiError('Screening unavailable', 503, 'SCREENING_UNAVAILABLE'));
    expect(await createPostAction({}, draft())).toEqual({ error: 'unavailable' });
  });
});

describe('social Server Actions never trust the client', () => {
  it.each([
    ['follow', () => followAction({}, form({ id: ID, follow: 'yes', customerId: ID }))],
    ['block', () => blockAction({}, form({ id: 'not-a-uuid', block: 'yes' }))],
    ['like', () => likeAction({}, form({ handle: 'short', like: 'yes' }))],
    ['comment forged', () => commentAction({}, form({ handle: HANDLE, body: 'hi', authorId: ID }))],
    ['comment markup', () => commentAction({}, form({ handle: HANDLE, body: '<b>x</b>' }))],
    ['report kind', () => reportAction({}, form({ handle: HANDLE, reasonCode: 'spam_or_duplicate', kind: 'review' }))],
    ['comment delete forged', () => deleteCommentAction({}, form({ handle: HANDLE, post: HANDLE, authorId: ID }))],
    ['comment delete handle', () => deleteCommentAction({}, form({ handle: 'x', post: HANDLE }))],
    ['withdraw handle', () => withdrawPostAction({}, form({ handle: 'x' }))],
    ['report reason', () => reportAction({}, form({ handle: HANDLE, reasonCode: 'made_up' }))],
    ['markRead', () => markReadAction({}, form({ id: 'x' }))],
    ['preference', () => setNotificationPreferenceAction({}, form({ kind: 'Bad Kind!', enabled: 'yes' }))],
    ['journey', () => shareJourneyAction({}, form({ id: 'x', share: 'yes' }))],
    ['profile name', () => saveProfileAction({}, form({ displayName: '', bio: '' }))],
    ['post kind', () => createPostAction({}, form({ kind: 'ad', body: 'x', contentLocale: 'en' }))],
    ['post markup', () => createPostAction({}, form({ kind: 'status', body: '<script>', contentLocale: 'en' }))],
    ['post locale', () => createPostAction({}, form({ kind: 'status', body: 'x', contentLocale: 'de' }))],
  ])('%s is refused before any request', async (_n, run) => {
    expect(await run()).toEqual({ error: 'invalid' });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('follow and unfollow use the right verb and only the id', async () => {
    fetcher.mockResolvedValue(undefined);
    expect(await followAction({}, form({ id: ID, follow: 'yes' }))).toEqual({ ok: true });
    expect(fetcher.mock.calls[0]![0]).toBe(`/community/social/follows/${ID}`); expect(fetcher.mock.calls[0]![1]?.method).toBe('PUT');
    await followAction({}, form({ id: ID, follow: 'no' }));
    expect(fetcher.mock.calls[1]![1]?.method).toBe('DELETE');
  });

  it('a report goes to the generic reports route as a post report', async () => {
    fetcher.mockResolvedValue(undefined);
    await reportAction({}, form({ handle: HANDLE, reasonCode: 'spam_or_duplicate' }));
    expect(fetcher.mock.calls[0]![0]).toBe('/community/interactions/reports');
    expect(JSON.parse(String(fetcher.mock.calls[0]![1]?.body))).toEqual({ kind: 'post', handle: HANDLE, reasonCode: 'spam_or_duplicate' });
  });

  it('a post is created first and the image is uploaded to the new handle; a failed picture keeps the post', async () => {
    fetcher.mockResolvedValueOnce({ handle: HANDLE, state: 'pending' });
    fetcher.mockRejectedValueOnce(new ApiError('bad', 400, 'COMMUNITY_MEDIA_INVALID'));
    const f = form({ kind: 'status', body: 'Hello', contentLocale: 'en' });
    const png = new File([new Uint8Array([1, 2, 3])], 'a.png', { type: 'image/png' });
    Object.defineProperty(png, 'arrayBuffer', { value: async () => new ArrayBuffer(3) }); // jsdom's File lacks it; Node and the Worker have it
    f.set('image', png);
    expect(await createPostAction({}, f)).toEqual({ error: 'invalid', handle: HANDLE });
    expect(fetcher.mock.calls[0]![0]).toBe('/community/posts');
    expect(fetcher.mock.calls[1]![0]).toBe(`/community/media/posts/${HANDLE}`);
    expect(fetcher.mock.calls[1]![1]?.method).toBe('PUT');
  });

  it('recovers a failed picture on the same existing post without creating a second post', async () => {
    const f = form({ handle: HANDLE });
    const picture = new File([new Uint8Array([1, 2, 3])], 'a.png', { type: 'image/png' });
    Object.defineProperty(picture, 'arrayBuffer', { value: async () => new ArrayBuffer(3) });
    f.set('image', picture);
    fetcher.mockResolvedValue(undefined);
    expect(await replacePostImageAction({}, f)).toEqual({ ok: true });
    expect(fetcher.mock.calls[0]![0]).toBe(`/community/media/posts/${HANDLE}`);
    expect(fetcher.mock.calls[0]![1]?.method).toBe('PUT');
    expect(await removePostImageAction({}, form({ handle: HANDLE }))).toEqual({ ok: true });
    expect(fetcher.mock.calls[1]![0]).toBe(`/community/media/posts/${HANDLE}`);
    expect(fetcher.mock.calls[1]![1]?.method).toBe('DELETE');
    expect(await removePostImageAction({}, form({ handle: HANDLE, customerId: ID }))).toEqual({ error: 'invalid' });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('refuses a non-image or oversized picture without creating the post', async () => {
    const f = form({ kind: 'status', body: 'Hello', contentLocale: 'en' });
    f.set('image', new File([new Uint8Array([1])], 'a.gif', { type: 'image/gif' }));
    expect(await createPostAction({}, f)).toEqual({ error: 'invalid' });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([[404, 'off'], [429, 'rate'], [409, 'invalid'], [500, 'unavailable']] as const)('maps API %i to %s', async (status, expected) => {
    fetcher.mockRejectedValue(new ApiError('x', status, 'X'));
    expect(await followAction({}, form({ id: ID, follow: 'yes' }))).toEqual({ error: expected });
  });

  it('does not swallow session redirect control flow', async () => {
    const redirect = Object.assign(new Error('NEXT_REDIRECT'), { digest: 'NEXT_REDIRECT;replace;/loyalty/login;307;' });
    fetcher.mockRejectedValue(redirect);
    await expect(followAction({}, form({ id: ID, follow: 'yes' }))).rejects.toBe(redirect);
  });

  it('COMMUNITY-FINAL-01: comment report, comment delete, post withdraw and undo share use the right route and verb', async () => {
    fetcher.mockResolvedValue(undefined);
    await reportAction({}, form({ handle: HANDLE, reasonCode: 'spam_or_duplicate', kind: 'comment' }));
    expect(JSON.parse(String(fetcher.mock.calls[0]![1]?.body))).toEqual({ kind: 'comment', handle: HANDLE, reasonCode: 'spam_or_duplicate' });
    await deleteCommentAction({}, form({ handle: HANDLE, post: HANDLE }));
    expect(fetcher.mock.calls[1]![0]).toBe(`/community/interactions/comments/${HANDLE}`); expect(fetcher.mock.calls[1]![1]?.method).toBe('DELETE');
    await withdrawPostAction({}, form({ handle: HANDLE }));
    expect(fetcher.mock.calls[2]![0]).toBe(`/community/posts/${HANDLE}`); expect(fetcher.mock.calls[2]![1]?.method).toBe('DELETE');
    await reshareAction({}, form({ handle: HANDLE, share: 'no' }));
    expect(fetcher.mock.calls[3]![0]).toBe(`/community/interactions/posts/${HANDLE}/share`); expect(fetcher.mock.calls[3]![1]?.method).toBe('DELETE');
  });

  it('E-5: edit sends only the body to PATCH, rejects forged fields and markup, and maps a closed window to its own error', async () => {
    fetcher.mockResolvedValue(undefined);
    expect(await editPostAction({}, form({ handle: HANDLE, body: '  Better text  ' }))).toEqual({ ok: true });
    expect(fetcher.mock.calls[0]![0]).toBe(`/community/posts/${HANDLE}`);
    expect(fetcher.mock.calls[0]![1]?.method).toBe('PATCH');
    expect(JSON.parse(String(fetcher.mock.calls[0]![1]?.body))).toEqual({ body: 'Better text' });
    expect(await editPostAction({}, form({ handle: HANDLE, body: 'x', publishedAt: '2020-01-01' }))).toEqual({ error: 'invalid' });
    expect(await editPostAction({}, form({ handle: HANDLE, body: '<b>x</b>' }))).toEqual({ error: 'invalid' });
    expect(await editPostAction({}, form({ handle: 'short', body: 'x' }))).toEqual({ error: 'invalid' });
    expect(fetcher).toHaveBeenCalledTimes(1);
    fetcher.mockRejectedValueOnce(new ApiError('closed', 409, 'EDIT_WINDOW_CLOSED'));
    expect(await editPostAction({}, form({ handle: HANDLE, body: 'late' }))).toEqual({ error: 'closed' });
    fetcher.mockRejectedValueOnce(new ApiError('nf', 404, 'NOT_FOUND'));
    expect(await editPostAction({}, form({ handle: HANDLE, body: 'not mine' }))).toEqual({ error: 'off' });
  });

  it('D5: a member who has not accepted updated terms gets a distinct error for every new activity, not a generic failure', async () => {
    const paused = () => new ApiError('Accept the updated terms.', 403, 'COMMUNITY_TERMS_ACCEPTANCE_REQUIRED');
    fetcher.mockRejectedValue(paused());
    expect(await likeAction({}, form({ handle: HANDLE, like: 'yes' }))).toEqual({ error: 'terms' });
    expect(await followAction({}, form({ id: '11111111-1111-4111-8111-111111111111', follow: 'yes' }))).toEqual({ error: 'terms' });
    expect(await editPostAction({}, form({ handle: HANDLE, body: 'text' }))).toEqual({ error: 'terms' });
    expect(await createPostAction({}, form({ kind: 'status', body: 'hello', contentLocale: 'en' }))).toEqual({ error: 'terms' });
    fetcher.mockRejectedValueOnce(new ApiError('other', 403, 'FORBIDDEN'));
    expect(await editPostAction({}, form({ handle: HANDLE, body: 'text' }))).toEqual({ error: 'unavailable' });
  });
});
