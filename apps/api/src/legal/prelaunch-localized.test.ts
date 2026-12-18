import { INTENDED_UI_LOCALES } from '@echo-grid-feedback/shared-types';
import { describe, expect, it } from 'vitest';
import { PRELAUNCH_LEGAL_PREVIEW } from './prelaunch-legal-preview';
import { localizationProvenance, localizedLegalCatalogue, localizedLegalLocalesAvailable, RTL_LEGAL_LOCALES } from './prelaunch-localized';

const PENDING = /\[PENDING[^\]]*\]/g;
const SLUGS = Object.keys(PRELAUNCH_LEGAL_PREVIEW);
const count = (text: string, token: string): number => text.split(token).length - 1;

describe('MASTER-03B localized provisional legal catalogues', () => {
  it('covers all 16 interface locales and 14 documents', () => {
    expect(SLUGS).toHaveLength(14);
    expect(localizedLegalLocalesAvailable().sort()).toEqual([...INTENDED_UI_LOCALES].sort());
  });

  for (const locale of INTENDED_UI_LOCALES.filter((l) => l !== 'en')) {
    it(`${locale}: structural parity with the English source`, () => {
      const catalogue = localizedLegalCatalogue(locale);
      expect(catalogue).not.toBeNull();
      for (const slug of SLUGS) {
        const source = PRELAUNCH_LEGAL_PREVIEW[slug as keyof typeof PRELAUNCH_LEGAL_PREVIEW];
        const entry = catalogue?.[slug as keyof typeof PRELAUNCH_LEGAL_PREVIEW];
        expect(entry, slug).toBeDefined();
        const body = entry?.body ?? '';
        expect(entry?.title.length ?? 0).toBeGreaterThan(0);
        // Every unresolved factual placeholder survives verbatim and in the same multiset.
        expect([...(body.match(PENDING) ?? [])].sort(), `${locale}/${slug} placeholders`).toEqual([...(source.body.match(PENDING) ?? [])].sort());
        // The provisional marker and legal-owner / brand names are never translated away.
        expect(body).toContain('PROVISIONAL INTERNAL TEST DOCUMENT — NOT FINAL PUBLIC TERMS');
        expect(count(body, 'INFINICUS LLC'), `${locale}/${slug} owner`).toBe(count(source.body, 'INFINICUS LLC'));
        expect(count(body, 'Tentaship'), `${locale}/${slug} brand`).toBe(count(source.body, 'Tentaship'));
        expect(body).toContain('master-03-preview-1');
        // Never claims professional certification or legal review as having happened.
        expect(body).not.toMatch(/Echo Grid/i);
      }
    });
  }

  it('declares provenance and right-to-left presentation correctly', () => {
    expect(localizationProvenance('en')).toBe('authoritative_source');
    expect(localizationProvenance('fr')).toBe('machine_assisted_draft');
    expect([...RTL_LEGAL_LOCALES].sort()).toEqual(['ar', 'ur']);
  });
});
