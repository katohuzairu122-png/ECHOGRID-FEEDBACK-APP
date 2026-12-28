import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FAMILY_FUNDING_ACCEPTANCE_VERSION, FAMILY_FUNDING_ACCEPTANCE_WORDING, STARTER_COST_ACCEPTANCE_VERSION, STARTER_COST_ACCEPTANCE_WORDING } from '@echo-grid-feedback/shared-types';

/**
 * D12-TRANSITION-RECONCILIATION-R01: the approved financial obligation wording is code-owned and shown verbatim. No message catalogue (approved or unreviewed draft, any locale)
 * may carry, paraphrase-key or override it, so an unreviewed translation can never change what a merchant accepts. Acceptance is checked by VERSION on the server, never by text.
 */
const root = resolve(__dirname, '../..');
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.json') ? [join(dir, e.name)] : []));
const catalogues = [...files(join(root, 'messages')), ...files(join(root, 'localization-drafts'))];
const text = new Map(catalogues.map((f) => [f, readFileSync(f, 'utf8')]));

describe('approved financial wording is not translatable', () => {
  it('finds the catalogues it is meant to scan', () => { expect(catalogues.length).toBeGreaterThan(40); });
  it.each([
    ['starter cost acceptance wording', STARTER_COST_ACCEPTANCE_WORDING],
    ['family funding acceptance wording', FAMILY_FUNDING_ACCEPTANCE_WORDING],
    ['starter cost acceptance version', STARTER_COST_ACCEPTANCE_VERSION],
    ['family funding acceptance version', FAMILY_FUNDING_ACCEPTANCE_VERSION],
  ])('no catalogue contains the %s', (_label, value) => {
    const needle = JSON.stringify(value).slice(1, -1);
    const hits = [...text].filter(([, body]) => body.includes(needle)).map(([f]) => f);
    expect(hits).toEqual([]);
  });
  it('no catalogue key is named like an acceptance wording or version (a translatable copy cannot be introduced under a new key)', () => {
    const keyed = [...text].filter(([, body]) => /"(?:costAcceptance(?:Wording|Version)|fundingAcceptance(?:Wording|Version)|acceptanceWording)"/.test(body)).map(([f]) => f);
    expect(keyed).toEqual([]);
  });
});
