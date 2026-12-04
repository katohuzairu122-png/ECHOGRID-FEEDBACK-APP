import { describe, expect, it } from 'vitest';
import en from '../../messages/en/loyalty.json';
import es from '../../messages/es/loyalty.json';
import fr from '../../messages/fr/loyalty.json';
import ar from '../../messages/ar/loyalty.json';
import { buildDesignFromForm, currentDesign, DEFAULT_DESIGN, STAMP_ICONS, PROGRESS_STYLES, valuesFromDesign, type CardDesignDto } from './card-designs';

const form = (o: Record<string, string>) => ({ get: (k: string) => (k in o ? o[k]! : null) });
const dto = (id: string, version: number, status: CardDesignDto['status']): CardDesignDto => ({ id, programId: 'p', version, status, design: {}, createdAt: '' });

describe('card designer form (CONT-01)', () => {
  it('builds a design from the form, lowercasing colours and reading checkboxes', () => {
    const d = buildDesignFromForm(form({ programmeName: '  Cafe  ', backgroundColor: '#FFFFFF', textColor: '#000000', accentColor: '#1D4ED8', stampIcon: 'coffee', progressStyle: 'ring', showQr: 'on', termsText: ' t ' }));
    expect(d).toMatchObject({ programmeName: 'Cafe', backgroundColor: '#ffffff', accentColor: '#1d4ed8', stampIcon: 'coffee', progressStyle: 'ring', showQr: true, showTier: false, showRewardAvailability: false, termsText: 't' });
  });
  it('emits only well-formed asset ids for the three image slots, and never extra keys or links', () => {
    const ID = '6f0f1c5e-0000-4000-8000-0000000000a1';
    const d = buildDesignFromForm(form({ programmeName: 'x', logoAssetId: ID, backgroundAssetId: 'https://evil.example/x.png', productAssetId: 'abcdefgh12', earnedStampAssetId: ID, evil: '1' }));
    expect(Object.keys(d).sort()).toEqual(['accentColor', 'backgroundColor', 'earnedStampAssetId', 'layout', 'logoAssetId', 'progressStyle', 'programmeName', 'showQr', 'showRewardAvailability', 'showTier', 'stampIcon', 'termsText', 'textColor', 'typography'].sort());
    expect(d.logoAssetId).toBe(ID);
    expect(JSON.stringify(d)).not.toContain('evil');
  });
  it('emits no asset keys when none is chosen, and reads stored ids back defensively', () => {
    const ID = '6f0f1c5e-0000-4000-8000-0000000000a1';
    expect(Object.keys(buildDesignFromForm(form({ programmeName: 'x' })))).not.toContain('logoAssetId');
    expect(valuesFromDesign({ logoAssetId: ID, productAssetId: 7, backgroundAssetId: 'nope' })).toMatchObject({ logoAssetId: ID });
    expect(valuesFromDesign({ logoAssetId: ID }).productAssetId).toBeUndefined();
  });
  it('OD-37: layout and typography come from the form and fall back to defaults when unknown', () => {
    expect(buildDesignFromForm(form({ layout: 'split', typography: 'serif' }))).toMatchObject({ layout: 'split', typography: 'serif' });
    expect(buildDesignFromForm(form({ layout: 'free', typography: 'comic' }))).toMatchObject({ layout: 'classic', typography: 'sans' });
  });
  it('falls back to a default for an unknown icon or style (the API still validates)', () => {
    const d = buildDesignFromForm(form({ stampIcon: 'skull', progressStyle: 'x' }));
    expect(d.stampIcon).toBe(DEFAULT_DESIGN.stampIcon);
    expect(d.progressStyle).toBe(DEFAULT_DESIGN.progressStyle);
  });
  it('reads stored JSON defensively', () => {
    expect(valuesFromDesign(undefined)).toEqual(DEFAULT_DESIGN);
    const v = valuesFromDesign({ programmeName: 5, stampIcon: 'crown', showQr: 'yes', textColor: '#222222' });
    expect(v.programmeName).toBe('');
    expect(v.stampIcon).toBe('crown');
    expect(v.showQr).toBe(true);
    expect(v.textColor).toBe('#222222');
  });
  it('picks the highest-version draft and published design', () => {
    const r = currentDesign([dto('a', 1, 'published'), dto('b', 2, 'draft'), dto('c', 3, 'archived'), dto('d', 1, 'draft')]);
    expect(r.draft?.id).toBe('b');
    expect(r.published?.id).toBe('a');
    expect(currentDesign([])).toEqual({ draft: undefined, published: undefined });
  });
});

describe('card designer messages', () => {
  const locales = { en, es, fr, ar } as unknown as Record<string, { cardDesigner: Record<string, unknown>; staff: { subnav: Record<string, string> } }>;
  const keys = (v: unknown, p = ''): string[] => (v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => keys(x, p ? `${p}.${k}` : k)) : [p]);
  it('has the same keys in every language and a subnav label', () => {
    const base = keys(locales.en!.cardDesigner).sort();
    for (const [loc, m] of Object.entries(locales)) {
      expect(keys(m.cardDesigner).sort(), loc).toEqual(base);
      expect(m.staff.subnav.card, loc).toBeTruthy();
    }
  });
  it('translates every stamp icon and progress style', () => {
    for (const [loc, m] of Object.entries(locales)) {
      const c = m.cardDesigner as { icons: Record<string, string>; styles: Record<string, string> };
      for (const i of STAMP_ICONS) expect(c.icons[i], `${loc}:${i}`).toBeTruthy();
      for (const s of PROGRESS_STYLES) expect(c.styles[s], `${loc}:${s}`).toBeTruthy();
    }
  });
});
