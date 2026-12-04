import { describe, expect, it } from 'vitest';
import { LOYALTY_PROGRAM_TYPES, programRegistry } from '@echo-grid-feedback/shared-types';
import { CARD_DESIGN_KEYS, validateCardDesign } from './card-design';
import { findStarterCardDesign, listStarterCardDesigns, STARTER_CARD_DESIGNS } from './card-design-starters';

describe('A11 starter card designs', () => {
  it('has exactly five starters for each of the eight canonical programme types', () => {
    expect(LOYALTY_PROGRAM_TYPES).toHaveLength(8);
    for (const type of LOYALTY_PROGRAM_TYPES) expect(listStarterCardDesigns(type)).toHaveLength(5);
    expect(STARTER_CARD_DESIGNS).toHaveLength(40);
    expect(new Set(STARTER_CARD_DESIGNS.map((s) => s.id)).size).toBe(40);
  });
  it('each starter passes the existing card-design validation unchanged (readable, visual only)', () => {
    for (const s of STARTER_CARD_DESIGNS) expect(validateCardDesign({ ...s.design })).toEqual(s.design);
  });
  it('carries no rule, balance, link or asset reference: only allowlisted visual keys', () => {
    for (const s of STARTER_CARD_DESIGNS) {
      for (const key of Object.keys(s.design)) expect(CARD_DESIGN_KEYS as readonly string[]).toContain(key);
      expect(JSON.stringify(s.design)).not.toMatch(/https?:|AssetId|stampsRequired|"balance"/i);
    }
  });
  it('mirrors the programme registry availability (LP-08 listed but unavailable)', () => {
    for (const r of programRegistry()) expect(listStarterCardDesigns(r.type).every((s) => s.programmeAvailable === r.available)).toBe(true);
    expect(findStarterCardDesign('LP-08.classic')?.programmeAvailable).toBe(false);
    expect(findStarterCardDesign('LP-99.classic')).toBeUndefined();
  });
  it('the five starters of a type look different from each other', () => {
    const looks = listStarterCardDesigns('LP-01').map((s) => `${s.design.backgroundColor}/${s.design.accentColor}/${s.design.stampIcon}`);
    expect(new Set(looks).size).toBe(5);
  });
  it('OD-37: the five starters of every type differ in layout, not only colour', () => {
    for (const type of LOYALTY_PROGRAM_TYPES) {
      const list = listStarterCardDesigns(type);
      expect(new Set(list.map((s) => s.design.layout)).size).toBe(5);
      expect(new Set(list.map((s) => `${s.design.layout}/${s.design.typography}`)).size).toBe(5);
    }
  });
});
