import { describe, expect, it } from 'vitest';
import { previewCardDesign } from './card-design-preview';

const base = { programmeName: 'Morning Brew', backgroundColor: '#1F2937', textColor: '#FFFFFF', accentColor: '#F59E0B', stampIcon: 'coffee', progressStyle: 'stamps_grid', showTier: true, showRewardAvailability: true, showQr: true, termsText: 'Valid at all branches.' };

describe('previewCardDesign', () => {
  it('returns the normalised design with measured contrast and the required minimums', () => {
    const r = previewCardDesign(base);
    expect(r).toMatchObject({ ok: true, design: { backgroundColor: '#1f2937', textColor: '#ffffff' }, minimums: { text: 4.5, accent: 3 } });
    if (r.ok) { expect(r.contrast.text).toBeGreaterThan(4.5); expect(r.contrast.accent).toBeGreaterThan(3); }
  });
  it('reports a validation failure as a message, never a thrown error', () => {
    expect(previewCardDesign({ ...base, textColor: '#1f2937' })).toMatchObject({ ok: false });
    expect(previewCardDesign({ ...base, points: 5 })).toMatchObject({ ok: false });
    expect(previewCardDesign({ ...base, logoAssetId: 'https://evil.example/x.png' })).toMatchObject({ ok: false });
  });
  it('never echoes unknown keys and refuses rule or balance fields', () => {
    for (const key of ['stampsRequired', 'balance', 'rewardId', 'earnRate']) expect(previewCardDesign({ ...base, [key]: 1 })).toMatchObject({ ok: false });
  });
});
