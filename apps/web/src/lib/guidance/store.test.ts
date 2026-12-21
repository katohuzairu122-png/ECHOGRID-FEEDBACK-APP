// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { readGuidance, tutorialStatus, writeGuidance } from './store';

beforeEach(() => localStorage.clear());

describe('UGS-01A guidance store', () => {
  it('keeps activation, tutorial progress, completion and dismissal as separate records per scope', () => {
    writeGuidance('a', (s) => ({ ...s, activation: { ...s.activation, paused: true }, tutorials: { rewards: { status: 'dismissed', step: 0, revision: '2.1' } } }));
    expect(readGuidance('a').activation.paused).toBe(true);
    expect(readGuidance('b').activation.paused).toBe(false);
    expect(readGuidance('b').tutorials).toEqual({});
    expect(tutorialStatus(readGuidance('a'), 'rewards', '2.1')).toBe('dismissed');
  });

  it('treats progress from an older revision of a tutorial as not started', () => {
    writeGuidance('a', (s) => ({ ...s, tutorials: { rewards: { status: 'completed', step: 1, revision: '1.1' } } }));
    expect(tutorialStatus(readGuidance('a'), 'rewards', '2.1')).toBe('new');
  });

  it('ignores corrupt or hostile stored values', () => {
    localStorage.setItem('tentaship:guidance:v2:a', '{"activation":{"paused":"yes","lastStep":999},"tutorials":{"x":{"status":"hacked","step":1,"revision":"1"}},"offered":[1,"ok"],"active":{"id":5}}');
    const state = readGuidance('a');
    expect(state.activation).toEqual({ paused: false, lastStep: 10, complete: false });
    expect(state.tutorials).toEqual({});
    expect(state.offered).toEqual(['ok']);
    expect(state.active).toBeNull();
    localStorage.setItem('tentaship:guidance:v2:a', 'not json');
    expect(readGuidance('a').suggestions).toBe(true);
  });

  it('returns a stable snapshot until the stored value changes', () => {
    expect(readGuidance('a')).toBe(readGuidance('a'));
    writeGuidance('a', (s) => ({ ...s, suggestions: false }));
    expect(readGuidance('a').suggestions).toBe(false);
    expect(readGuidance('a')).toBe(readGuidance('a'));
  });
});
