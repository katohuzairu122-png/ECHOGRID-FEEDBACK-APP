import { describe, expect, it } from 'vitest';
import { buildRfmConfigFromForm, isSegment, sortedSegments, RFM_SEGMENTS } from './rfm';

const form = (entries: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(entries)) f.set(k, v); return f; };

describe('buildRfmConfigFromForm', () => {
  it('parses bounds and rules, skipping blank rows', () => {
    const c = buildRfmConfigFromForm(form({ recencyDayBounds: '30, 60,90', frequencyBounds: '2 5', monetaryBounds: '10.500,50', lookbackDays: '365', rule0Segment: 'champions', rule0RecencyMin: '4', rule0FrequencyMin: '3', rule1Segment: '', rule2Segment: 'new', rule2First: '14' }));
    expect(c).toEqual({ version: 1, lookbackDays: 365, recencyDayBounds: [30, 60, 90], frequencyBounds: [2, 5], monetaryBounds: ['10.500', '50'], rules: [
      { segment: 'champions', recency: { min: 4 }, frequency: { min: 3 } },
      { segment: 'new', firstPurchaseWithinDays: 14 },
    ] });
  });
  it('assumes no thresholds: empty input stays empty for the API to refuse', () => {
    const c = buildRfmConfigFromForm(form({}));
    expect(c.recencyDayBounds).toEqual([]);
    expect(c.rules).toEqual([]);
    expect('lookbackDays' in c).toBe(false);
  });
  it('carries non-numeric input through as NaN rather than dropping it', () => {
    const c = buildRfmConfigFromForm(form({ recencyDayBounds: '30,abc', rule0Segment: 'loyal', rule0RecencyMin: 'x' }));
    expect(Number.isNaN(c.recencyDayBounds[1])).toBe(true);
    expect(Number.isNaN(c.rules[0]!.recency!.min!)).toBe(true);
  });
  it('keeps monetary bounds as exact text', () => {
    expect(buildRfmConfigFromForm(form({ monetaryBounds: '0.001,1000.000' })).monetaryBounds).toEqual(['0.001', '1000.000']);
  });
});

describe('helpers', () => {
  it('lists every segment in order, defaulting missing counts to zero', () => {
    const rows = sortedSegments({ champions: 3 } as never);
    expect(rows.map((r) => r.segment)).toEqual([...RFM_SEGMENTS]);
    expect(rows[0]!.count).toBe(3);
    expect(rows[1]!.count).toBe(0);
  });
  it('validates a segment filter', () => {
    expect(isSegment('loyal')).toBe(true);
    expect(isSegment('bogus')).toBe(false);
    expect(isSegment(undefined)).toBe(false);
  });
});
