import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { createHash, randomUUID } from 'node:crypto';
import { buildDb } from '../../src/db/client';
import { LegalDocumentService } from '../../src/legal/legal-document.service';
import { BusinessService } from '../../src/businesses/business.service';
import { BusinessAgreementService } from '../../src/legal/business-agreement.service';
import { B2bTermsBridgeService } from '../../src/legal/b2b-terms-bridge.service';

/**
 * LEGAL-CENTER-01G against REAL Postgres (a disposable database; never shared): Business Services Agreement acceptance at business creation,
 * and the read-only B2B terms bridge. Everything is synthetic. Business acceptance is separate from customer Terms and from B2B terms.
 */
describe.skipIf(!process.env.DATABASE_URL)('LEGAL-CENTER-01G business agreement + B2B bridge (real Postgres)', () => {
  const run = randomUUID().slice(0, 8);
  let client: Client;
  let legal: LegalDocumentService;
  let author = '', reviewer = '', publisher = '';
  let db: ReturnType<typeof buildDb>;
  const sha = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');

  const user = async (label: string) => (await client.query<{ id: string }>(
    'INSERT INTO users(email,password_hash,full_name,status,platform_role) VALUES($1,$2,$3,$4,$5) RETURNING id',
    [`lc01g-${label}-${run}@example.test`, 'unused', label, 'active', label === 'owner' ? null : 'admin'])).rows[0]!.id;

  async function publish(slug: 'business-services-agreement' | 'b2b-participation-terms', body: string, locale: 'en' | 'fr' = 'en') {
    const v = await legal.createDraft(author, { slug, locale, jurisdiction: 'GLOBAL', title: `SYNTHETIC ${slug}`, body });
    await legal.submit(v.id, author); await legal.approve(v.id, reviewer, 'synthetic-ref');
    if (locale !== 'en') await legal.setTranslationStatus(v.id, reviewer, 'approved');
    await legal.publish(v.id, publisher, '2027-01-01');
    return v.id;
  }
  const accept = async (businessId: string) => (await client.query('select * from business_agreement_acceptances where business_id=$1', [businessId])).rows;
  const create = (enabled: boolean, name: string, agreement?: { versionId: string; locale: 'en' | 'fr' }, owner?: string) =>
    new BusinessService(db, { agreementEnabled: enabled }).createBusiness({ name: `${name} ${run}`, ...(agreement ? { agreement } : {}) }, owner ?? ownerId);
  let ownerId = '';

  beforeAll(async () => {
    if (!['localhost', '127.0.0.1'].includes(new URL(process.env.DATABASE_URL!).hostname)) throw new Error('LC-01G test requires a disposable loopback PostgreSQL database.');
    client = new Client({ connectionString: process.env.DATABASE_URL }); await client.connect();
    db = buildDb(client); legal = new LegalDocumentService(db);
    [author, reviewer, publisher, ownerId] = [await user('a'), await user('r'), await user('p'), await user('owner')];
  });
  afterAll(async () => { await client.end(); });

  it('inert with the gate off, even with a published agreement: no requirement, nothing required or recorded', async () => {
    const v = await publish('business-services-agreement', `SYNTHETIC AGREEMENT ONLY — NOT LEGALLY APPROVED ${run} v1`);
    expect(await new BusinessAgreementService(db, { enabled: false }).requirement('en')).toEqual({ active: false, agreement: null });
    const r = await create(false, 'Gate off');
    expect(await accept(r.businessId)).toHaveLength(0);
    expect(v).toBeTruthy();
  });

  it('gate on and published: creation without acceptance is refused before any write (422)', async () => {
    const before = (await client.query<{ n: number }>('select count(*)::int n from businesses')).rows[0]!.n;
    await expect(create(true, 'No accept')).rejects.toMatchObject({ code: 'BUSINESS_AGREEMENT_REQUIRED', status: 422 });
    expect((await client.query<{ n: number }>('select count(*)::int n from businesses')).rows[0]!.n).toBe(before);
  });

  it('records the exact version, digest and acceptor, and replays idempotently', async () => {
    const req = await new BusinessAgreementService(db, { enabled: true }).requirement('en');
    expect(req.active).toBe(true);
    const agreement = { versionId: req.agreement!.versionId, locale: 'en' as const };
    const r = await create(true, 'Accepts', agreement);
    const rows = await accept(r.businessId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ legal_document_version_id: agreement.versionId, accepted_by_user_id: ownerId, source: 'business_creation', content_digest: req.agreement!.contentDigest });
    const again = await create(true, 'Accepts', agreement);
    expect(again).toMatchObject({ businessId: r.businessId, replayed: true });
    expect(await accept(r.businessId)).toHaveLength(1);
  });

  it('refuses an unknown, draft or wrong-document version (409), and writes nothing', async () => {
    // One unpublished version per document, language and jurisdiction exists at a time: reuse a leftover one when the database is reused.
    const existing = (await client.query<{ id: string }>("select v.id from legal_document_versions v join legal_documents d on d.id=v.document_id where d.slug='business-services-agreement' and v.locale='es' and v.jurisdiction='GLOBAL' and v.status in ('draft','in_review','approved') limit 1")).rows[0];
    const draft = existing ?? await legal.createDraft(author, { slug: 'business-services-agreement', locale: 'es', jurisdiction: 'GLOBAL', title: 'draft', body: `SYNTHETIC DRAFT ${run}` });
    const other = await publish('b2b-participation-terms', `SYNTHETIC B2B ${run} v1`);
    for (const versionId of [randomUUID(), draft.id, other]) {
      await expect(create(true, 'Stale', { versionId, locale: 'en' })).rejects.toMatchObject({ code: 'BUSINESS_AGREEMENT_STALE', status: 409 });
    }
    expect((await client.query('select 1 from businesses where name=$1', [`Stale ${run}`])).rowCount).toBe(0);
  });

  it('keeps the version the owner saw when it is superseded before submission, and refuses it for a new form', async () => {
    const seen = (await new BusinessAgreementService(db, { enabled: true }).requirement('en')).agreement!.versionId;
    await publish('business-services-agreement', `SYNTHETIC AGREEMENT ONLY — NOT LEGALLY APPROVED ${run} v2`);
    await expect(create(true, 'Late', { versionId: seen, locale: 'en' })).rejects.toMatchObject({ code: 'BUSINESS_AGREEMENT_STALE' });
    const current = (await new BusinessAgreementService(db, { enabled: true }).requirement('en')).agreement!;
    expect(current.versionId).not.toBe(seen);
    const r = await create(true, 'Fresh', { versionId: current.versionId, locale: 'en' });
    expect((await accept(r.businessId))[0]).toMatchObject({ legal_document_version_id: current.versionId, version_no: current.versionNo });
  });

  it('serves the requested language only when published, otherwise English', async () => {
    const fr = await publish('business-services-agreement', `SYNTHETIC ACCORD ${run}`, 'fr');
    const service = new BusinessAgreementService(db, { enabled: true });
    expect((await service.requirement('fr')).agreement!.versionId).toBe(fr);
    expect((await service.requirement('es')).agreement!.locale).toBe('en');
  });

  it('does not touch consent_grants or B2B acceptance receipts', async () => {
    const n = async () => (await client.query<{ n: number }>('select (select count(*) from consent_grants)::int + (select count(*) from b2b_terms_acceptance_receipts)::int n')).rows[0]!.n;
    const before = await n();
    const cur = (await new BusinessAgreementService(db, { enabled: true }).requirement('en')).agreement!;
    await create(true, 'Separate', { versionId: cur.versionId, locale: 'en' });
    expect(await n()).toBe(before);
  });

  describe('B2B terms bridge (read-only)', () => {
    const bridge = () => new B2bTermsBridgeService(db);
    const activate = async (text: string) => {
      const id = randomUUID();
      await client.query("update b2b_terms_versions set state='retired', retired_at=now() where state='active'");
      await client.query("insert into b2b_terms_versions(id,version,terms_digest,state) values($1,$2,$3,'draft')", [id, `synthetic-${id.slice(0, 8)}`, sha(text)]);
      await client.query('insert into b2b_terms_documents(terms_version_id,terms_text,authored_by_user_id) values($1,$2,$3)', [id, text, author]);
      await client.query("update b2b_terms_versions set state='active', effective_at='2020-01-01T00:00:00Z' where id=$1", [id]);
      return id;
    };

    it('Legal Center text published but B2B terms not active: awaiting activation, nothing is opened', async () => {
      await client.query("update b2b_terms_versions set state='retired', retired_at=now() where state='active'");
      const s = await bridge().status();
      expect(s.state).toBe('awaiting_b2b_activation');
      expect(JSON.stringify(s)).not.toMatch(/digest|hash/i);
    });

    it('active B2B terms: identical vs different from the Legal Center text', async () => {
      const same = (await client.query<{ body: string }>("select v.body from legal_document_versions v join legal_documents d on d.id=v.document_id where d.slug='b2b-participation-terms' and v.status='published' and v.locale='en'")).rows[0]!.body;
      await activate(same);
      expect(await bridge().status()).toMatchObject({ state: 'available', match: 'identical' });
      await activate(`${same} (different)`);
      expect(await bridge().status()).toMatchObject({ state: 'available', match: 'different' });
    });

    it('writes nothing', async () => {
      const n = async () => (await client.query<{ n: number }>('select (select count(*) from b2b_terms_versions)::int + (select count(*) from legal_document_versions)::int + (select count(*) from b2b_terms_acceptance_receipts)::int n')).rows[0]!.n;
      const before = await n(); await bridge().status(); expect(await n()).toBe(before);
    });
  });
});
