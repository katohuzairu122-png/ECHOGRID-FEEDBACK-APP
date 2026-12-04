import { describe, expect, it } from 'vitest';
import { CardDesignError, checkPublishable, contrastRatio, validateCardDesign } from './card-design';

const base = {
  programmeName: 'Morning Brew Rewards', backgroundColor: '#1F2937', textColor: '#FFFFFF', accentColor: '#F59E0B',
  stampIcon: 'coffee', progressStyle: 'stamps_grid', showTier: true, showRewardAvailability: true, showQr: true, termsText: 'Valid at all branches.',
};

describe('contrast', () => {
  it('computes WCAG ratios', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#777777', '#777777')).toBe(1);
  });
});

describe('visual configuration only', () => {
  it('accepts a valid design and normalizes colours', () => {
    expect(validateCardDesign(base)).toMatchObject({ programmeName: 'Morning Brew Rewards', backgroundColor: '#1f2937', textColor: '#ffffff' });
  });
  it.each(['points', 'stampsRequired', 'balance', 'rewardId', 'tierThreshold', 'earnRate'])('refuses the rule or balance field %s', (key) => {
    expect(() => validateCardDesign({ ...base, [key]: 10 })).toThrow(/not a visual setting/);
  });
  it('requires every visual choice from the allowlist', () => {
    expect(() => validateCardDesign({ ...base, stampIcon: 'skull' })).toThrow(CardDesignError);
    expect(() => validateCardDesign({ ...base, progressStyle: 'custom' })).toThrow(CardDesignError);
    expect(() => validateCardDesign({ ...base, showQr: 'yes' })).toThrow(/true or false/);
  });
});

describe('colours and readability', () => {
  it('refuses non-hex colours (no named, rgb() or css injection)', () => {
    for (const bad of ['red', 'rgb(0,0,0)', '#fff', '#12345', 'url(x)', '#GGGGGG']) expect(() => validateCardDesign({ ...base, backgroundColor: bad })).toThrow(/#rrggbb/);
  });
  it('refuses unreadable text and invisible accents', () => {
    expect(() => validateCardDesign({ ...base, textColor: '#222222' })).toThrow(/not readable/);
    expect(() => validateCardDesign({ ...base, accentColor: '#1F2938' })).toThrow(/not visible/);
  });
});

describe('text and image safety', () => {
  it('refuses markup, links, control and direction-override characters in text', () => {
    expect(() => validateCardDesign({ ...base, programmeName: '<b>Brew</b>' })).toThrow(/plain text/);
    expect(() => validateCardDesign({ ...base, termsText: 'See https://example.com' })).toThrow(/plain text/);
    expect(() => validateCardDesign({ ...base, termsText: 'abc‮def' })).toThrow(/direction-override/);
  });
  it('bounds text length and requires a name', () => {
    expect(() => validateCardDesign({ ...base, programmeName: '' })).toThrow(/1 to 40/);
    expect(() => validateCardDesign({ ...base, programmeName: 'x'.repeat(41) })).toThrow(/1 to 40/);
    expect(() => validateCardDesign({ ...base, termsText: 'x'.repeat(601) })).toThrow(/0 to 600/);
  });
  it('accepts Arabic text', () => {
    expect(validateCardDesign({ ...base, programmeName: 'مكافآت الصباح' }).programmeName).toBe('مكافآت الصباح');
  });
  it('accepts stored asset references only, never links or inline data', () => {
    expect(validateCardDesign({ ...base, logoAssetId: 'a1b2c3d4e5f6' }).logoAssetId).toBe('a1b2c3d4e5f6');
    for (const bad of ['https://evil.example/x.png', 'data:image/png;base64,AAAA', '../etc/passwd', 'short']) {
      expect(() => validateCardDesign({ ...base, logoAssetId: bad })).toThrow(/stored asset reference/);
    }
  });
});

describe('controlled publication', () => {
  const design = validateCardDesign({ ...base, logoAssetId: 'a1b2c3d4e5f6' });
  it('publishes when every asset belongs to the business and the programme can show a card', () => {
    expect(checkPublishable(design, new Set(['a1b2c3d4e5f6']), 'active')).toEqual({ ok: true, problems: [] });
    expect(checkPublishable(design, new Set(['a1b2c3d4e5f6']), 'draft').ok).toBe(true);
  });
  it("refuses another tenant's or a missing asset", () => {
    expect(checkPublishable(design, new Set(['zzzzzzzzzz']), 'active').ok).toBe(false);
  });
  it('refuses a suspended or ended programme', () => {
    expect(checkPublishable(design, new Set(['a1b2c3d4e5f6']), 'suspended').ok).toBe(false);
    expect(checkPublishable(design, new Set(['a1b2c3d4e5f6']), 'ended').ok).toBe(false);
  });
  it('requires earned and unearned stamp images together', () => {
    const d = validateCardDesign({ ...base, earnedStampAssetId: 'earned12345' });
    expect(checkPublishable(d, new Set(['earned12345']), 'active').problems).toEqual(['an earned stamp image needs a matching unearned stamp image']);
  });
});

describe('OD-37 layout, typography and product image', () => {
  it('normalizes a legacy design without layout or typography', () => {
    expect(validateCardDesign(base)).toMatchObject({ layout: 'classic', typography: 'sans' });
  });
  it('accepts allowlisted layout, typography and a stored product image reference', () => {
    expect(validateCardDesign({ ...base, layout: 'split', typography: 'serif', productAssetId: 'abcdefgh12345678' })).toMatchObject({ layout: 'split', typography: 'serif', productAssetId: 'abcdefgh12345678' });
  });
  it('refuses unknown layouts, unknown typography and product images that are links or inline data', () => {
    expect(() => validateCardDesign({ ...base, layout: 'free' })).toThrow(CardDesignError);
    expect(() => validateCardDesign({ ...base, typography: 'comic' })).toThrow(CardDesignError);
    expect(() => validateCardDesign({ ...base, productAssetId: 'https://x.test/a.png' })).toThrow(/stored asset reference/);
  });
  it('a product image of another business cannot be published', () => {
    const d = validateCardDesign({ ...base, productAssetId: 'abcdefgh12345678' });
    expect(checkPublishable(d, new Set(), 'active').ok).toBe(false);
    expect(checkPublishable(d, new Set(['abcdefgh12345678']), 'active').ok).toBe(true);
  });
});
