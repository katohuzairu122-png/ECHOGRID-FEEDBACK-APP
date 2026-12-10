import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { LegalDocumentService } from '../../src/legal/legal-document.service';
import { appDbOf } from '../helpers/runtime-db';

/**
 * LEGAL-CENTER-01A against REAL Postgres: the document lifecycle, the database triggers that must hold for a direct
 * SQL session, two-person publication, draft invisibility on the public readers, version history and the audit trail.
 * Legal rows are append-only by design; every test uses a per-run jurisdiction code so reruns never collide.
 */
describe.skipIf(!process.env.DATABASE_URL)('legal document governance (integration)', () => {
  const RUN = Date.now().toString(36).toUpperCase().slice(-3).padStart(3, 'X');
  const PREFIX = String.fromCharCode(65 + Math.floor(Math.random() * 26));
  let client: Client;
  let service: LegalDocumentService;
  let author: string;
  let reviewer: string;
  let publisher: string;
  let n = 0;

  const user = async (label: string) =>
    (await client.query<{ id: string }>(
      'INSERT INTO users(email,password_hash,full_name,status,platform_role) VALUES($1,$2,$3,$4,$5) RETURNING id',
      [`legal01a-${label}-${RUN}-${Date.now()}@example.test`, 'unused', label, 'active', 'admin'],
    )).rows[0]!.id;
  /** A fresh jurisdiction per test so one-open-draft and one-published indexes never cross tests. */
  const juris = () => `ZZ-${PREFIX}${(n += 1).toString(36).toUpperCase().padStart(2, '0')}`;
  const draft = (j: string, over: Record<string, unknown> = {}) =>
    service.createDraft(author, { slug: 'terms-of-service', locale: 'en', jurisdiction: j, title: 'Terms (test)', body: 'Test body.', ...over } as never);
  async function toApproved(j: string, over: Record<string, unknown> = {}) {
    const v = await draft(j, over);
    await service.submit(v.id, author);
    return service.approve(v.id, reviewer, 'ref-123');
  }

  beforeAll(async () => {
    client = new Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    service = new LegalDocumentService(appDbOf(buildDb(client)));
    author = await user('author');
    reviewer = await user('reviewer');
    publisher = await user('publisher');
  });
  afterAll(async () => { await client.end(); });

  it('seeds the fourteen fixed documents', async () => {
    expect((await client.query('SELECT count(*)::int c FROM legal_documents')).rows[0].c).toBe(14);
  });

  it('runs the full lifecycle and records an audit event for every step', async () => {
    const j = juris();
    const v = await draft(j);
    expect(v.status).toBe('draft');
    await service.submit(v.id, author);
    const approved = await service.approve(v.id, reviewer, 'counsel-ref-1');
    expect(approved.status).toBe('approved');
    const published = await service.publish(v.id, publisher, '2027-01-01');
    expect(published.status).toBe('published');
    expect(published.effectiveDate).toBe('2027-01-01');
    const events = (await service.events(v.id)).map((e) => e.event);
    expect(events).toEqual(['created', 'submitted', 'approved', 'published']);
  });

  it('keeps drafts, in-review and approved versions off the public readers', async () => {
    const j = juris();
    const v = await draft(j);
    expect(await service.getPublished('terms-of-service', 'en', j)).toBeNull();
    await service.submit(v.id, author);
    expect(await service.getPublished('terms-of-service', 'en', j)).toBeNull();
    await service.approve(v.id, reviewer);
    expect(await service.getPublished('terms-of-service', 'en', j)).toBeNull();
    await expect(service.getPublicVersion('terms-of-service', v.id)).rejects.toMatchObject({ code: 'LEGAL_NOT_FOUND' });
    expect((await service.publicHistory('terms-of-service')).some((h) => h.versionId === v.id)).toBe(false);
    await service.publish(v.id, publisher, '2027-01-01');
    const live = await service.getPublished('terms-of-service', 'en', j);
    expect(live?.versionId).toBe(v.id);
    expect(JSON.stringify(live)).not.toContain(author);
    expect(JSON.stringify(live)).not.toContain(reviewer);
  });

  it('enforces separation of duties in the service', async () => {
    const j = juris();
    const v = await draft(j);
    await expect(service.submit(v.id, reviewer)).rejects.toMatchObject({ code: 'LEGAL_SEPARATION_OF_DUTIES' });
    await service.submit(v.id, author);
    await expect(service.approve(v.id, author)).rejects.toMatchObject({ code: 'LEGAL_SEPARATION_OF_DUTIES' });
    await service.approve(v.id, reviewer);
    await expect(service.publish(v.id, author, '2027-01-01')).rejects.toMatchObject({ code: 'LEGAL_SEPARATION_OF_DUTIES' });
  });

  it('refuses to publish an unapproved version and to skip states', async () => {
    const j = juris();
    const v = await draft(j);
    await expect(service.publish(v.id, publisher, '2027-01-01')).rejects.toMatchObject({ code: 'LEGAL_STATE_CONFLICT' });
    await expect(service.approve(v.id, reviewer)).rejects.toMatchObject({ code: 'LEGAL_STATE_CONFLICT' });
    await service.submit(v.id, author);
    await expect(service.publish(v.id, publisher, '2027-01-01')).rejects.toMatchObject({ code: 'LEGAL_STATE_CONFLICT' });
  });

  it('requires a valid effective date and refuses an invented one', async () => {
    const v = await toApproved(juris());
    await expect(service.publish(v.id, publisher, 'soon')).rejects.toMatchObject({ code: 'LEGAL_CONTENT_INVALID' });
    await expect(service.publish(v.id, publisher, '2027-13-45')).rejects.toMatchObject({ code: 'LEGAL_CONTENT_INVALID' });
  });

  it('supersedes the previous published version atomically and keeps history', async () => {
    const j = juris();
    const v1 = await toApproved(j);
    await service.publish(v1.id, publisher, '2027-01-01');
    const v2 = await toApproved(j, { body: 'Second body.' });
    expect(v2.versionNo).toBe(2);
    await service.publish(v2.id, publisher, '2027-06-01');
    expect((await service.getPublished('terms-of-service', 'en', j))?.versionId).toBe(v2.id);
    const history = (await service.publicHistory('terms-of-service')).filter((h) => h.jurisdiction === j);
    expect(history.map((h) => h.status).sort()).toEqual(['published', 'superseded']);
    expect((await service.getPublicVersion('terms-of-service', v1.id)).status).toBe('superseded');
    expect((await service.events(v1.id)).map((e) => e.event)).toContain('superseded');
  });

  it('allows only one open version per document, locale and jurisdiction', async () => {
    const j = juris();
    await draft(j);
    await expect(draft(j)).rejects.toMatchObject({ code: 'LEGAL_STATE_CONFLICT' });
  });

  it('makes submitted text immutable at the database, even for direct SQL', async () => {
    const v = await toApproved(juris());
    await expect(client.query('UPDATE legal_document_versions SET body = $2 WHERE id = $1', [v.id, 'tampered'])).rejects.toThrow(/immutable/);
    await service.publish(v.id, publisher, '2027-01-01');
    await expect(client.query('UPDATE legal_document_versions SET effective_date = $2 WHERE id = $1', [v.id, '2030-01-01'])).rejects.toThrow(/immutable/);
    await expect(client.query('UPDATE legal_document_versions SET title = $2 WHERE id = $1', [v.id, 'x'])).rejects.toThrow(/immutable/);
    await expect(client.query('DELETE FROM legal_document_versions WHERE id = $1', [v.id])).rejects.toThrow(/never deleted/);
    await expect(client.query('TRUNCATE legal_document_events')).rejects.toThrow(/LEGAL_TRUNCATE_DENIED/);
  });

  it('blocks direct SQL shortcuts: publishing a draft, self-approval, illegal transitions', async () => {
    const v = await draft(juris());
    await expect(client.query("UPDATE legal_document_versions SET status = 'published' WHERE id = $1", [v.id])).rejects.toThrow();
    await service.submit(v.id, author);
    await expect(client.query(
      "UPDATE legal_document_versions SET status = 'approved', approved_at = now(), approved_by = $2 WHERE id = $1", [v.id, author],
    )).rejects.toThrow(/approver_not_author/);
    await expect(client.query("UPDATE legal_document_versions SET status = 'superseded', superseded_at = now() WHERE id = $1", [v.id])).rejects.toThrow(/illegal legal version transition/);
  });

  it('keeps the audit trail append-only', async () => {
    const v = await draft(juris());
    await expect(client.query("UPDATE legal_document_events SET event = 'edited' WHERE version_id = $1", [v.id])).rejects.toThrow(/append-only/);
    await expect(client.query('DELETE FROM legal_document_events WHERE version_id = $1', [v.id])).rejects.toThrow(/append-only/);
    await expect(client.query('UPDATE legal_documents SET slug = slug')).rejects.toThrow(/never changed/);
  });

  it('requires a separate approval for a translation before it can be published', async () => {
    const j = juris();
    const fr = await toApproved(j, { locale: 'fr', governingLocale: 'en' });
    await expect(service.publish(fr.id, publisher, '2027-01-01')).rejects.toMatchObject({ code: 'LEGAL_STATE_CONFLICT' });
    await service.setTranslationStatus(fr.id, reviewer, 'approved');
    const published = await service.publish(fr.id, publisher, '2027-01-01');
    expect(published.governingLocale).toBe('en');
    expect((await service.getPublished('terms-of-service', 'en', j))).toBeNull();
    expect((await service.getPublished('terms-of-service', 'fr', j))?.translationStatus).toBe('approved');
    // LC-01I: the public index states the approval of every published language.
    const entry = (await service.listPublicDocuments()).find((d) => d.slug === 'terms-of-service');
    expect(entry?.published.find((p) => p.locale === 'fr' && p.jurisdiction === j)?.translationStatus).toBe('approved');
  });

  it('returns an in-review version to draft with a recorded reason, and only the author may edit drafts', async () => {
    const v = await draft(juris());
    await expect(service.saveDraft(v.id, reviewer, { body: 'x' })).rejects.toMatchObject({ code: 'LEGAL_SEPARATION_OF_DUTIES' });
    const edited = await service.saveDraft(v.id, author, { body: 'Edited body.' });
    expect(edited.contentDigest).not.toBe(v.contentDigest);
    await service.submit(v.id, author);
    await expect(service.returnToDraft(v.id, author, 'no')).rejects.toMatchObject({ code: 'LEGAL_SEPARATION_OF_DUTIES' });
    const back = await service.returnToDraft(v.id, reviewer, 'Clause 4 needs counsel input.');
    expect(back.status).toBe('draft');
    expect((await service.events(v.id)).map((e) => e.event)).toEqual(['created', 'edited', 'submitted', 'returned']);
  });
});
