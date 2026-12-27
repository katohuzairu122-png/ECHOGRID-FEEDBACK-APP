import { describe, expect, it } from 'vitest';
import { STARTER_PALETTES, colourContrast, defaultProgrammeName, starterIdentitySchema } from '@echo-grid-feedback/shared-types';
import { validateCardDesign, contrastRatio, CARD_LIMITS } from './card-design/card-design';
import { findStarterCardDesign } from './card-design/card-design-starters';

describe('D12-MASTER-R01 programme identity', () => {
  const base = findStarterCardDesign('LP-03.classic')!.design;
  it.each(STARTER_PALETTES.map((p) => [p.key, p] as const))('preset palette %s passes the card-design rules', (_k, p) => {
    expect(contrastRatio(p.textColor, p.backgroundColor)).toBeGreaterThanOrEqual(CARD_LIMITS.minTextContrast);
    expect(() => validateCardDesign({ ...base, programmeName: 'Royal Coffee Rewards', backgroundColor: p.backgroundColor, textColor: p.textColor, accentColor: p.accentColor })).not.toThrow();
  });
  it('the shared contrast rule agrees with the card-design module, and the schema refuses unreadable colours', () => {
    expect(colourContrast('#ffffff', '#111827')).toBeCloseTo(contrastRatio('#ffffff', '#111827'), 5);
    const ok = { programmeName: 'X', backgroundColor: '#ffffff', textColor: '#fefefe', accentColor: '#f0f0f0' };
    expect(starterIdentitySchema.safeParse(ok).success).toBe(false);
  });
  it('derives the default name from the business, within 40 characters', () => {
    expect(defaultProgrammeName('Royal Coffee')).toBe('Royal Coffee Rewards');
    expect(defaultProgrammeName('A'.repeat(80)).length).toBeLessThanOrEqual(40);
    expect(defaultProgrammeName('   ')).toBe('Rewards');
  });
  it('the identity schema refuses unknown keys and non-hex colours', () => {
    const ok = { programmeName: 'X', backgroundColor: '#111827', textColor: '#ffffff', accentColor: '#fbbf24' };
    expect(starterIdentitySchema.safeParse(ok).success).toBe(true);
    expect(starterIdentitySchema.safeParse({ ...ok, extra: 1 }).success).toBe(false);
    expect(starterIdentitySchema.safeParse({ ...ok, accentColor: 'red' }).success).toBe(false);
    expect(starterIdentitySchema.safeParse({ ...ok, logoAssetId: 'https://x/y.png' }).success).toBe(false);
  });
});
