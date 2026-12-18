import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LEGAL_DOCUMENT_SLUGS } from '../db/schema/legal-documents';
import { PRELAUNCH_LEGAL_PREVIEW } from './prelaunch-legal-preview';

const bundle = JSON.parse(
  readFileSync(resolve(__dirname, '../../../../docs/legal/prelaunch/preview.en.json'), 'utf8'),
) as Record<string, { title: string; body: string }>;

describe('MASTER-03 provisional legal catalogue', () => {
  it('mirrors the committed bundle and covers every governed slug', () => {
    expect(PRELAUNCH_LEGAL_PREVIEW).toEqual(bundle);
    expect(Object.keys(bundle).sort()).toEqual([...LEGAL_DOCUMENT_SLUGS].sort());
  });

  it('keeps every document substantive, numbered, labelled and free of invented facts', () => {
    for (const [slug, doc] of Object.entries(bundle)) {
      expect(doc.body, slug).toContain('PROVISIONAL INTERNAL TEST DOCUMENT');
      expect(doc.body, slug).toContain('Public effective date: pending final release');
      expect(doc.body, slug).toContain('No legal or human translation review is represented');
      expect(doc.body, slug).toMatch(/\n1\. /);
      expect(doc.body.length, slug).toBeGreaterThan(700);
    }
  });

  it('names INFINICUS LLC as owner and keeps unverified facts as placeholders', () => {
    for (const slug of ['terms-of-service', 'privacy-policy', 'business-services-agreement', 'legal-contact-notices']) {
      expect(bundle[slug]!.body, slug).toContain('INFINICUS LLC');
    }
    const contact = bundle['legal-contact-notices']!.body;
    expect(contact).toContain('[PENDING VERIFIED ADDRESS]');
    expect(contact).toContain('[PENDING JURISDICTION]');
    expect(bundle['terms-of-service']!.body).toContain('[PENDING');
    expect(bundle['privacy-policy']!.body).toContain('[PENDING');
  });
});
