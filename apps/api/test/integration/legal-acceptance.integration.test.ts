import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { buildDb } from '../../src/db/client';
import { LegalDocumentService } from '../../src/legal/legal-document.service';
import { LegalAcceptanceService } from '../../src/legal/legal-acceptance.service';
import { createEmailRegistrationService } from '../../src/customer-auth/customer-email-auth.service';
import { customerChallengeDigest } from '../../src/customer-auth/customer-email-challenge-digest';

/**
 * LEGAL-CENTER-01D against REAL Postgres (a disposable database; never shared): version-bound Terms acceptance in the EXISTING
 * consent ledger, written in the same transaction as the account; inert when the gate is off or nothing is published; refusing
 * stale or unpublished versions; optional marketing recorded only when chosen; re-acceptance after a newly published version.
 * All text is synthetic. Legal rows are append-only, so the GLOBAL Terms/Privacy are published once per run (superseding earlier runs).
 */
describe.skipIf(!process.env.DATABASE_URL)('LEGAL-CENTER-01D acceptance (real Postgres)', () => {
  const secret = 'integration-only-hmac-key-with-more-than-thirty-two-bytes';
  const run = randomUUID().slice(0, 8);
  let client: Client;
  let legal: LegalDocumentService;
  let author = '', reviewer = '', publisher = '';
  const emails: string[] = [];
  let initiallyEmpty = false;
  const delivered: Array<{ recipient: string; challengeId: string; proof: string }> = [];

  const user = async (label: string) => (await client.query<{ id: string }>(
    'INSERT INTO users(email,password_hash,full_name,status,platform_role) VALUES($1,$2,$3,$4,$5) RETURNING id',
    [`lc01d-${label}-${run}@example.test`, 'unused', label, 'active', 'admin'])).rows[0]!.id;

  /** Drives one GLOBAL/en document to published, whatever state a previous run left it in (a published one is superseded by a new version). */
  async function publish(slug: 'terms-of-service' | 'privacy-policy', title: string) {
    const open = (await client.query<{ id: string; status: string }>(
      `SELECT v.id, v.status FROM legal_document_versions v JOIN legal_documents d ON d.id = v.document_id
        WHERE d.slug=$1 AND v.locale='en' AND v.jurisdiction='GLOBAL' AND v.status IN ('draft','in_review','approved')`, [slug])).rows[0];
    let id = open?.id; let status = open?.status;
    if (!id) { id = (await legal.createDraft(author, { slug, locale: 'en', jurisdiction: 'GLOBAL', title, body: 'SYNTHETIC TEST TEXT ONLY.' })).id; status = 'draft'; }
    if (status === 'draft') { await legal.submit(id, author); status = 'in_review'; }
    if (status === 'in_review') { await legal.approve(id, reviewer, 'synthetic-ref'); status = 'approved'; }
    await legal.publish(id, publisher, '2027-01-01');
    return id;
  }
  const published = async (slug: string) => (await client.query<{ id: string; version_no: number }>(
    `SELECT v.id, v.version_no FROM legal_document_versions v JOIN legal_documents d ON d.id=v.document_id
      WHERE d.slug=$1 AND v.locale='en' AND v.jurisdiction='GLOBAL' AND v.status='published'`, [slug])).rows[0];

  const registration = (enabled: boolean) => createEmailRegistrationService({
    db: buildDb(client), hmacSecret: secret, passwordPolicy: { minLength: 12 },
    hasher: { hash: async () => 'pbkdf2$1000$c2FsdA$aGFzaA' } as never,
    deliver: async (m) => { delivered.push({ recipient: m.recipient, challengeId: m.challengeId, proof: m.proof }); },
    legalAcceptanceEnabled: enabled,
  });
  async function register(enabled: boolean, legalInput?: { termsVersionId: string; privacyVersionId: string; marketing: boolean }) {
    const email = `lc01d-${emails.length}-${run}@example.test`;
    emails.push(email);
    const service = registration(enabled);
    await service.requestProof(email, undefined, { name: 'Synthetic Customer', password: 'correct horse battery staple', legal: legalInput, locale: 'en' });
    const d = delivered.at(-1)!;
    expect(d.recipient).toBe(email);
    const done = await service.completeRegistration({ challengeId: d.challengeId, proof: d.proof });
    return { email, done };
  }
  const grants = async (customerId: string) => (await client.query(
    'SELECT purpose, status, resource_type, resource_id, consent_version, scope, metadata FROM consent_grants WHERE customer_id=$1 ORDER BY purpose', [customerId])).rows;

  beforeAll(async () => {
    client = new Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    legal = new LegalDocumentService(buildDb(client));
    author = await user('author'); reviewer = await user('reviewer'); publisher = await user('publisher');
    initiallyEmpty = !(await published('terms-of-service')) && !(await published('privacy-policy'));
  });
  afterAll(async () => {
    await client.query('DELETE FROM customers WHERE id IN (SELECT customer_id FROM customer_credentials WHERE login_email = ANY($1::text[]))', [emails]);
    await client.query('DELETE FROM customer_auth_challenges WHERE subject_digest = ANY($1::text[])', [
      await Promise.all(emails.map((e) => customerChallengeDigest({ secret, purpose: 'email_registration', field: 'subject', value: e }))),
    ]);
    await client.end();
  });

  it('is inert before anything is published (fresh database only), even with the gate on', async () => {
    if (!initiallyEmpty) return; // legal rows are append-only: only meaningful on a clean database (always true in CI)
    const svc = new LegalAcceptanceService(buildDb(client), { enabled: true });
    expect(await svc.requirements('en')).toEqual({ active: false, terms: null, privacy: null });
    const { done } = await register(true);
    expect(done.ok).toBe(true);
    if (done.ok) expect(await grants(done.customerId)).toEqual([]);
    // Only the Terms published is still inactive: both texts are needed.
    await publish('terms-of-service', 'Synthetic Terms');
    expect((await svc.requirements('en')).active).toBe(false);
  });

  it('with the gate OFF and texts published, registration is unchanged and records nothing', async () => {
    await publish('terms-of-service', 'Synthetic Terms'); await publish('privacy-policy', 'Synthetic Privacy');
    const svc = new LegalAcceptanceService(buildDb(client), { enabled: false });
    expect((await svc.requirements('en')).active).toBe(false);
    const { done } = await register(false);
    expect(done.ok).toBe(true);
    if (done.ok) expect(await grants(done.customerId)).toEqual([]);
  });

  it('with the gate ON, refuses a missing or stale acceptance and never creates the account', async () => {
    const terms = await published('terms-of-service'); const privacy = await published('privacy-policy');
    const before = (await client.query('SELECT count(*)::int n FROM customers')).rows[0].n;
    const svc = new LegalAcceptanceService(buildDb(client), { enabled: true });
    expect((await svc.requirements('en')).active).toBe(true);
    await expect(svc.validate(undefined, 'en')).rejects.toMatchObject({ code: 'LEGAL_ACCEPTANCE_REQUIRED', status: 422 });
    await expect(svc.validate({ termsVersionId: randomUUID(), privacyVersionId: privacy!.id, marketing: false }, 'en')).rejects.toMatchObject({ code: 'LEGAL_VERSION_STALE', status: 409 });
    // The privacy id in the terms slot (wrong document) is stale too.
    await expect(svc.validate({ termsVersionId: privacy!.id, privacyVersionId: terms!.id, marketing: false }, 'en')).rejects.toMatchObject({ code: 'LEGAL_VERSION_STALE' });
    const service = registration(true);
    await expect(service.requestProof(`x-${run}@example.test`, undefined, { name: 'N', password: 'correct horse battery staple', locale: 'en' })).rejects.toMatchObject({ code: 'LEGAL_ACCEPTANCE_REQUIRED' });
    expect((await client.query('SELECT count(*)::int n FROM customers')).rows[0].n).toBe(before);
  });

  it('records the exact published versions with the account, atomically; marketing only when chosen, separately', async () => {
    const terms = (await published('terms-of-service'))!; const privacy = (await published('privacy-policy'))!;
    const noMarketing = await register(true, { termsVersionId: terms.id, privacyVersionId: privacy.id, marketing: false });
    expect(noMarketing.done.ok).toBe(true);
    if (!noMarketing.done.ok) return;
    const rows = await grants(noMarketing.done.customerId);
    expect(rows.map((r) => r.purpose)).toEqual(['privacy_notice_presented', 'terms_acceptance']);
    const t = rows.find((r) => r.purpose === 'terms_acceptance');
    expect(t).toMatchObject({ status: 'active', resource_type: 'legal_document_version', resource_id: terms.id, consent_version: `v${terms.version_no}`, scope: 'terms-of-service:en:GLOBAL' });
    expect(t.metadata).toMatchObject({ slug: 'terms-of-service', source: 'registration', versionNo: terms.version_no });
    expect(t.metadata.contentDigest).toMatch(/^[0-9a-f]{64}$/);

    const withMarketing = await register(true, { termsVersionId: terms.id, privacyVersionId: privacy.id, marketing: true });
    if (!withMarketing.done.ok) throw new Error('registration failed');
    const rows2 = await grants(withMarketing.done.customerId);
    expect(rows2.map((r) => r.purpose)).toEqual(['platform_marketing', 'privacy_notice_presented', 'terms_acceptance']);
    expect(rows2.find((r) => r.purpose === 'platform_marketing')).toMatchObject({ status: 'active', resource_id: null });
  });

  it('records the version the customer SAW even if it was superseded before they confirmed their email', async () => {
    const terms = (await published('terms-of-service'))!; const privacy = (await published('privacy-policy'))!;
    const email = `lc01d-late-${run}@example.test`; emails.push(email);
    const service = registration(true);
    await service.requestProof(email, undefined, { name: 'Late Confirmer', password: 'correct horse battery staple', legal: { termsVersionId: terms.id, privacyVersionId: privacy.id, marketing: false }, locale: 'en' });
    const d = delivered.at(-1)!;
    await publish('terms-of-service', 'Synthetic Terms v-next'); // supersedes `terms`
    expect((await published('terms-of-service'))!.id).not.toBe(terms.id);
    const done = await service.completeRegistration({ challengeId: d.challengeId, proof: d.proof });
    if (!done.ok) throw new Error('registration failed');
    expect((await grants(done.customerId)).find((r) => r.purpose === 'terms_acceptance')!.resource_id).toBe(terms.id);
    // ...and the customer is now due to accept the new current version (re-acceptance), but not the unchanged Privacy text.
    const status = await new LegalAcceptanceService(buildDb(client), { enabled: true }).statusFor(done.customerId, 'en');
    expect(status.required).toBe(true);
    expect(status.items.find((i) => i.purpose === 'terms_acceptance')).toMatchObject({ accepted: false, reason: 'new_version' });
    expect(status.items.find((i) => i.purpose === 'privacy_notice_presented')).toMatchObject({ accepted: true, reason: 'current' });
  });

  it('re-acceptance records the new version idempotently and clears the requirement; the old record is untouched', async () => {
    const terms = (await published('terms-of-service'))!; const privacy = (await published('privacy-policy'))!;
    const svc = new LegalAcceptanceService(buildDb(client), { enabled: true });
    const email = `lc01d-reaccept-${run}@example.test`; emails.push(email);
    const customerId = (await client.query<{ id: string }>('INSERT INTO customers(full_name) VALUES($1) RETURNING id', ['Existing Customer'])).rows[0]!.id;
    try {
      let status = await svc.statusFor(customerId, 'en');
      expect(status.items.every((i) => i.reason === 'first' && !i.accepted)).toBe(true);
      const input = (await svc.validate({ termsVersionId: terms.id, privacyVersionId: privacy.id, marketing: false }, 'en'))!;
      const db = buildDb(client);
      await db.transaction((tx) => svc.recordInTx(tx, customerId, input, 're_acceptance', new Date()));
      await db.transaction((tx) => svc.recordInTx(tx, customerId, input, 're_acceptance', new Date())); // replay: no duplicate
      expect((await grants(customerId)).length).toBe(2);
      status = await svc.statusFor(customerId, 'en');
      expect(status).toMatchObject({ active: true, required: false });
      // Gate off: nothing is required of anyone.
      expect(await new LegalAcceptanceService(buildDb(client), { enabled: false }).statusFor(customerId, 'en')).toEqual({ active: false, required: false, items: [] });
    } finally {
      await client.query('DELETE FROM customers WHERE id=$1', [customerId]);
    }
  });

  it('the ledger still rejects an unknown purpose (the widened check is exact)', async () => {
    const customerId = (await client.query<{ id: string }>('INSERT INTO customers(full_name) VALUES($1) RETURNING id', ['Check Customer'])).rows[0]!.id;
    try {
      await expect(client.query("INSERT INTO consent_grants(customer_id,purpose) VALUES($1,'not_a_purpose')", [customerId])).rejects.toThrow(/consent_grants_purpose_check/);
      await client.query("INSERT INTO consent_grants(customer_id,purpose) VALUES($1,'terms_acceptance')", [customerId]);
    } finally {
      await client.query('DELETE FROM customers WHERE id=$1', [customerId]);
    }
  });
});
