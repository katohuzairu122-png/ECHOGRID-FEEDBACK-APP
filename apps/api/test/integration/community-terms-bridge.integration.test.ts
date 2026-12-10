import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { buildDb } from '../../src/db/client';
import { LegalDocumentService } from '../../src/legal/legal-document.service';
import { CommunityTermsBridgeService } from '../../src/legal/community-terms-bridge.service';
import { hashCommunityTermsContent, hashCommunityTermsManifest } from '../../src/community/community-terms-authority';

/**
 * LEGAL-CENTER-01F against REAL Postgres (a disposable database; never shared): the read-only status that relates the Legal Center's
 * community-participation-terms to the Community terms authority. Joining is open ONLY when the authority serves approved terms for the language;
 * a Legal Center publication alone never opens it. Everything is synthetic; the status writes nothing.
 */
describe.skipIf(!process.env.DATABASE_URL)('LEGAL-CENTER-01F community terms bridge (real Postgres)', () => {
  const run = randomUUID().slice(0, 8);
  let client: Client;
  let legal: LegalDocumentService;
  let service: CommunityTermsBridgeService;
  let author = '', reviewer = '', publisher = '';
  const BODY = (locale: string) => `SYNTHETIC COMMUNITY TERMS ONLY — NOT LEGALLY APPROVED (${locale}) ${run}`;

  const user = async (label: string) => (await client.query<{ id: string }>(
    'INSERT INTO users(email,password_hash,full_name,status,platform_role) VALUES($1,$2,$3,$4,$5) RETURNING id',
    [`lc01f-${label}-${run}@example.test`, 'unused', label, 'active', 'admin'])).rows[0]!.id;

  async function publishLegalCenter(locale: 'en' | 'fr', body: string) {
    const v = await legal.createDraft(author, { slug: 'community-participation-terms', locale, jurisdiction: 'GLOBAL', title: 'SYNTHETIC community terms', body });
    await legal.submit(v.id, author); await legal.approve(v.id, reviewer, 'synthetic-ref');
    if (locale !== 'en') await legal.setTranslationStatus(v.id, reviewer, 'approved');
    await legal.publish(v.id, publisher, '2027-01-01');
    return v.id;
  }
  /** Synthetic Community publication whose English artifact is exactly `enBody` (so it can be identical to, or different from, the Legal Center text). */
  async function publishAuthority(enBody: string) {
    const artifacts = await Promise.all((['en'] as const).map(async (locale) => ({ locale, content: enBody, contentHash: await hashCommunityTermsContent(enBody) })));
    const publication = { id: randomUUID(), purpose: 'community_membership', version: `synthetic-lc01f-${randomUUID().slice(0, 8)}`,
      approval: { status: 'approved', reference: 'synthetic-fixture-only', approvedAt: '2020-01-01T00:00:00Z' },
      publishedAt: '2020-01-02T00:00:00Z', effectiveAt: '2020-01-03T00:00:00Z', artifacts, manifestHash: '' };
    publication.manifestHash = await hashCommunityTermsManifest(publication as never);
    await client.query('insert into community_terms_publications(id,version,publication) values($1,$2,$3)', [publication.id, publication.version, publication]);
    await client.query("update community_terms_current set publication_id=$1 where purpose='community_membership'", [publication.id]);
    return publication;
  }
  const clearAuthority = () => client.query("update community_terms_current set publication_id=null where purpose='community_membership'");
  const counts = async () => (await client.query<{ n: string }>('select (select count(*) from community_terms_publications)::int+(select count(*) from legal_document_versions)::int as n')).rows[0]!.n;

  beforeAll(async () => {
    if (!['localhost', '127.0.0.1'].includes(new URL(process.env.DATABASE_URL!).hostname)) throw new Error('LC-01F test requires a disposable loopback PostgreSQL database.');
    client = new Client({ connectionString: process.env.DATABASE_URL }); await client.connect();
    const db = buildDb(client);
    legal = new LegalDocumentService(db); service = new CommunityTermsBridgeService(db);
    [author, reviewer, publisher] = [await user('a'), await user('r'), await user('p')];
    await client.query("insert into community_terms_current(purpose,publication_id) values('community_membership',null) on conflict do nothing");
    await clearAuthority();
  });
  afterAll(async () => { await clearAuthority(); await client.end(); });

  it('nothing published anywhere: joining is reported unavailable with no terms claimed', async () => {
    expect(await service.status('en')).toEqual({ state: 'no_published_terms', locale: 'en' });
  });

  it('Legal Center published but the Community authority has none: awaiting publication, joining stays closed', async () => {
    const id = await publishLegalCenter('en', BODY('en'));
    const s = await service.status('en');
    expect(s).toMatchObject({ state: 'awaiting_community_publication', locale: 'en', legalCenter: { versionId: id, versionNo: expect.any(Number) } });
    expect(JSON.stringify(s)).not.toMatch(/hash|publicationId|approval/i);
  });

  it('a Legal Center text in another language never stands in (no fallback): French status stays unavailable', async () => {
    expect(await service.status('fr')).toEqual({ state: 'no_published_terms', locale: 'fr' });
  });

  it('authority serves the SAME text as the Legal Center: available and identical', async () => {
    const p = await publishAuthority(BODY('en'));
    const s = await service.status('en');
    expect(s).toMatchObject({ state: 'available', locale: 'en', match: 'identical', community: { version: p.version, effectiveAt: p.effectiveAt } });
    expect(JSON.stringify(s)).not.toMatch(/hash|publicationId|approval/i);
  });

  it('authority serves a DIFFERENT text: available, and honestly reported as different', async () => {
    await publishAuthority(`${BODY('en')} (authority edition)`);
    expect(await service.status('en')).toMatchObject({ state: 'available', match: 'different' });
  });

  it('authority without any Legal Center text for that language: available, not in the Legal Center', async () => {
    await publishAuthority('SYNTHETIC authority-only text');
    expect(await service.status('fr')).toEqual({ state: 'no_published_terms', locale: 'fr' }); // authority has no French artifact
    const en = await service.status('en');
    expect(en).toMatchObject({ state: 'available', match: 'different' });
  });

  it('is read-only: reading the status writes nothing', async () => {
    const before = await counts();
    await service.status('en'); await service.status('fr');
    expect(await counts()).toBe(before);
  });

  it('a Legal Center publication does not open joining by itself, even after a newer version replaces it', async () => {
    await clearAuthority();
    await publishLegalCenter('en', BODY('en') + ' v-next');
    expect(await service.status('en')).toMatchObject({ state: 'awaiting_community_publication' });
  });
});
