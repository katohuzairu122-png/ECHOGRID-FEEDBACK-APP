import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
vi.mock('@/lib/actions/guidance-progress', () => ({ loadGuidanceProgressAction: vi.fn(async () => null), saveGuidanceProgressAction: vi.fn(async () => null) }));
import { guidanceProgressSchema } from '@echo-grid-feedback/shared-types';
import { emptyGuidanceState, type GuidanceState } from './store';
import { applyRemoteProgress, mergeProgress, toProgress, useGuidanceSync } from './sync';
import { readGuidance, writeGuidance } from './store';
import { loadGuidanceProgressAction, saveGuidanceProgressAction } from '@/lib/actions/guidance-progress';

const local = (overrides: Partial<GuidanceState> = {}): GuidanceState => ({ ...emptyGuidanceState(), ...overrides });

describe('UGS-02 guidance progress sync', () => {
  it('sends only durable progress, never the tour in progress or the observed activation state', () => {
    const progress = toProgress(local({ active: { id: 'rewards', step: 2 }, activation: { paused: true, lastStep: 3, complete: true }, offered: ['rewards', 'rewards', 'bad id'] }));
    expect(progress).toEqual({ version: 2, activation: { paused: true, lastStep: 3 }, tutorials: {}, suggestions: true, offered: ['rewards'] });
    expect(guidanceProgressSchema.safeParse(progress).success).toBe(true);
  });

  it('merges two devices: completed beats skipped beats in progress, suggestions are a union, newer revisions win', () => {
    const merged = mergeProgress(local({
      tutorials: { rewards: { status: 'in_progress', step: 3, revision: '2.1' }, tiers: { status: 'completed', step: 2, revision: '2.1' }, team: { status: 'completed', step: 1, revision: '2.1' } },
      offered: ['rewards'], active: { id: 'rewards', step: 3 },
    }), {
      version: 2, activation: { paused: true, lastStep: 2 }, suggestions: false, offered: ['tiers'],
      tutorials: { rewards: { status: 'completed', step: 0, revision: '2.1' }, tiers: { status: 'dismissed', step: 0, revision: '2.1' }, team: { status: 'in_progress', step: 0, revision: '2.2' } },
    }, false);
    expect(merged.tutorials).toEqual({
      rewards: { status: 'completed', step: 0, revision: '2.1' },
      tiers: { status: 'completed', step: 2, revision: '2.1' },
      team: { status: 'in_progress', step: 0, revision: '2.2' },
    });
    expect(merged.offered.sort()).toEqual(['rewards', 'tiers']);
    expect(merged.activation).toEqual({ paused: true, lastStep: 2, complete: false });
    expect(merged.suggestions).toBe(false);
    expect(merged.active).toEqual({ id: 'rewards', step: 3 }); // the tour on this device stays local
  });

  it('keeps this browser\'s unsaved switches when it has changes the account has not seen', () => {
    const merged = mergeProgress(local({ suggestions: false, activation: { paused: false, lastStep: 4, complete: false } }),
      { version: 2, activation: { paused: true, lastStep: 1 }, suggestions: true, offered: [], tutorials: {} }, true);
    expect(merged.suggestions).toBe(false);
    expect(merged.activation).toMatchObject({ paused: false, lastStep: 4 });
  });
});

describe('UGS-02 background sync hook', () => {
  beforeEach(() => { localStorage.clear(); vi.mocked(loadGuidanceProgressAction).mockReset(); vi.mocked(saveGuidanceProgressAction).mockReset(); });

  it('pulls the account copy into this browser, then saves later changes against the revision it read', async () => {
    vi.mocked(loadGuidanceProgressAction).mockResolvedValue({ revision: 4, state: { version: 2, activation: { paused: true, lastStep: 2 }, suggestions: true, offered: ['tiers'], tutorials: { tiers: { status: 'completed', step: 3, revision: '2.1' } } } });
    vi.mocked(saveGuidanceProgressAction).mockImplementation(async (_w, state) => ({ saved: true, state, revision: 5 }));
    renderHook(() => useGuidanceSync('scope-a', 'business', true));
    await waitFor(() => expect(readGuidance('scope-a').tutorials.tiers?.status).toBe('completed'));
    expect(readGuidance('scope-a').activation.paused).toBe(true);
    expect(saveGuidanceProgressAction).not.toHaveBeenCalled(); // nothing new to save
    vi.useFakeTimers();
    act(() => writeGuidance('scope-a', (s) => ({ ...s, suggestions: false })));
    await act(async () => { await vi.advanceTimersByTimeAsync(900); });
    vi.useRealTimers();
    expect(saveGuidanceProgressAction).toHaveBeenCalledWith('business', expect.objectContaining({ suggestions: false, offered: ['tiers'] }), 4);
  });

  it('writes nothing for mere viewing; saves this browser\'s progress, offered pages included, once a choice is made; does nothing while disabled', async () => {
    writeGuidance('scope-b', (s) => ({ ...s, offered: ['rewards'] }));
    vi.mocked(loadGuidanceProgressAction).mockResolvedValue({ state: null, revision: null });
    vi.mocked(saveGuidanceProgressAction).mockImplementation(async (_w, state) => ({ saved: true, state, revision: 1 }));
    renderHook(() => useGuidanceSync('scope-b', 'customer', true));
    await waitFor(() => expect(loadGuidanceProgressAction).toHaveBeenCalledTimes(1));
    vi.useFakeTimers();
    act(() => writeGuidance('scope-b', (s) => ({ ...s, offered: ['rewards', 'tiers'] }))); // another page offered a tutorial: still no write
    await act(async () => { await vi.advanceTimersByTimeAsync(900); });
    expect(saveGuidanceProgressAction).not.toHaveBeenCalled();
    act(() => writeGuidance('scope-b', (s) => ({ ...s, activation: { ...s.activation, paused: true } }))); // a choice
    await act(async () => { await vi.advanceTimersByTimeAsync(900); });
    vi.useRealTimers();
    expect(saveGuidanceProgressAction).toHaveBeenCalledWith('customer', expect.objectContaining({ offered: ['rewards', 'tiers'], activation: expect.objectContaining({ paused: true }) }), null);
    renderHook(() => useGuidanceSync('scope-c', 'customer', false));
    expect(loadGuidanceProgressAction).toHaveBeenCalledTimes(1);
  });

  it('never reads from the client when the page already tried on the server, even when that read failed', async () => {
    renderHook(() => useGuidanceSync('scope-s', 'customer', true, true));
    await act(async () => { await Promise.resolve(); });
    expect(loadGuidanceProgressAction).not.toHaveBeenCalled();
    expect(saveGuidanceProgressAction).not.toHaveBeenCalled();
  });

  it('merges another device\'s newer copy when a save is refused, then saves the merged copy', async () => {
    vi.mocked(loadGuidanceProgressAction).mockResolvedValue({ state: null, revision: null });
    writeGuidance('scope-d', (s) => ({ ...s, tutorials: { rewards: { status: 'completed', step: 4, revision: '2.1' } } }));
    vi.mocked(saveGuidanceProgressAction)
      .mockResolvedValueOnce({ saved: false, revision: 7, state: { version: 2, activation: { paused: false, lastStep: 0 }, suggestions: true, offered: [], tutorials: { team: { status: 'completed', step: 1, revision: '2.1' } } } })
      .mockImplementation(async (_w, state) => ({ saved: true, state, revision: 8 }));
    renderHook(() => useGuidanceSync('scope-d', 'business', true));
    await waitFor(() => expect(saveGuidanceProgressAction).toHaveBeenCalledTimes(2));
    expect(vi.mocked(saveGuidanceProgressAction).mock.calls[1]).toEqual(['business', expect.objectContaining({ tutorials: expect.objectContaining({ rewards: expect.anything(), team: expect.anything() }) }), 7]);
  });
});

describe('UGS-02 copy supplied with the page', () => {
  beforeEach(() => { localStorage.clear(); });
  it('applies the account copy before any guide decides, and ignores a copy older than one this browser already holds', () => {
    const remote = (revision: number, paused: boolean) => ({ revision, state: { version: 2, activation: { paused, lastStep: 1 }, suggestions: true, offered: [], tutorials: {} } });
    expect(applyRemoteProgress('scope-p', remote(3, true))).toBe(false);
    expect(readGuidance('scope-p').activation.paused).toBe(true);
    localStorage.setItem('tentaship:guidance:sync:scope-p', JSON.stringify({ revision: 5, dirty: false }));
    writeGuidance('scope-p', (s) => ({ ...s, activation: { ...s.activation, paused: false } }));
    applyRemoteProgress('scope-p', remote(4, true)); // a page rendered before this browser's revision-5 save
    expect(readGuidance('scope-p').activation.paused).toBe(false);
  });
});
