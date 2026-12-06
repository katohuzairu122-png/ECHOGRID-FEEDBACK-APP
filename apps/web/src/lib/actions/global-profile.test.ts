import { beforeEach, describe, expect, it, vi } from 'vitest';

const fetchMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/customer-api-client', () => ({ customerApiFetch: fetchMock }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

import { updateGlobalAvatarAction, updateGlobalProfileAction } from './global-profile';

function form(values: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.set(k, v);
  return f;
}

describe('updateGlobalProfileAction', () => {
  beforeEach(() => {
    fetchMock.mockReset();
  });

  it('sends only valid values, and turns empty fields into clears', async () => {
    fetchMock.mockResolvedValue({});
    const r = await updateGlobalProfileAction({}, form({ displayName: ' Mina ', bio: '', avatarKey: 'leaf' }));
    expect(r).toEqual({ saved: true });
    expect(fetchMock).toHaveBeenCalledWith('/customer-profile', { method: 'PUT', body: JSON.stringify({ displayName: 'Mina', bio: null }) });
  });
  it('refuses a name that is a link or an address without calling the API', async () => {
    expect(await updateGlobalProfileAction({}, form({ displayName: 'www.evil.com', bio: '', avatarKey: '' }))).toEqual({ error: 'invalid_name' });
    expect(await updateGlobalProfileAction({}, form({ displayName: 'a@b.co', bio: '', avatarKey: '' }))).toEqual({ error: 'invalid_name' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('refuses an over-long bio', async () => {
    expect(await updateGlobalProfileAction({}, form({ displayName: '', bio: 'x'.repeat(281) }))).toEqual({ error: 'invalid_bio' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('reports unavailable when the API fails, but lets a redirect through', async () => {
    fetchMock.mockRejectedValue(new Error('boom'));
    expect(await updateGlobalProfileAction({}, form({ displayName: 'Mina', bio: '', avatarKey: '' }))).toEqual({ error: 'unavailable' });
    const redirectError = { digest: 'NEXT_REDIRECT;replace;/loyalty/login;307;' };
    fetchMock.mockRejectedValue(redirectError);
    await expect(updateGlobalProfileAction({}, form({ displayName: 'Mina', bio: '', avatarKey: '' }))).rejects.toBe(redirectError);
  });
});

describe('updateGlobalAvatarAction', () => {
  beforeEach(() => {
    fetchMock.mockReset();
  });

  it('persists only the approved avatar on the signed-in profile and returns the confirmed key', async () => {
    fetchMock.mockResolvedValue({ avatarKey: 'sun' });
    await expect(updateGlobalAvatarAction(form({ avatarKey: 'sun', displayName: 'Unsubmitted', customerId: 'another' }))).resolves.toEqual({ avatarKey: 'sun' });
    expect(fetchMock).toHaveBeenCalledWith('/customer-profile', { method: 'PUT', body: '{"avatarKey":"sun"}' });
  });

  it('allows initials but rejects a missing or unapproved choice', async () => {
    fetchMock.mockResolvedValue({ avatarKey: null });
    await expect(updateGlobalAvatarAction(form({ avatarKey: '' }))).resolves.toEqual({ avatarKey: null });
    expect(fetchMock).toHaveBeenCalledWith('/customer-profile', { method: 'PUT', body: '{"avatarKey":null}' });
    await expect(updateGlobalAvatarAction(form({}))).resolves.toEqual({ error: 'invalid' });
    await expect(updateGlobalAvatarAction(form({ avatarKey: 'photo.png' }))).resolves.toEqual({ error: 'invalid' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('reports a recoverable save error and preserves the existing sign-in redirect', async () => {
    fetchMock.mockRejectedValueOnce(new Error('temporarily unavailable'));
    await expect(updateGlobalAvatarAction(form({ avatarKey: 'leaf' }))).resolves.toEqual({ error: 'unavailable' });
    const redirectError = { digest: 'NEXT_REDIRECT;replace;/loyalty/login;307;' };
    fetchMock.mockRejectedValueOnce(redirectError);
    await expect(updateGlobalAvatarAction(form({ avatarKey: 'leaf' }))).rejects.toBe(redirectError);
  });
});
