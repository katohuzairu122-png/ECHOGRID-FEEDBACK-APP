import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { PRELAUNCH_LEGAL_PREVIEW } from '../../src/legal/prelaunch-legal-preview';
import { LegalDocumentService } from '../../src/legal/legal-document.service';
import { LEGAL_DOCUMENT_SLUGS } from '../../src/db/schema/legal-documents';
import { CommunityMembershipService } from '../../src/community/community-membership.service';
import { hashCommunityTermsContent, hashCommunityTermsManifest } from '../../src/community/community-terms-authority';
import { communityActivityPaused } from '../../src/community/community-terms-pause';
import { SYNTHETIC_MEMBERSHIP_CONTROLS } from '../helpers/community-consent-fixtures';

const url = process.env.DATABASE_URL;
const bundle = JSON.parse(readFileSync(new URL('../../../../docs/legal/prelaunch/preview.en.json', import.meta.url), 'utf8')) as Record<string, { title: string; body: string }>;

describe('CG-01 provisional bundle', () => {
  it('covers exactly the governed document catalogue and labels every draft', () => {
    expect(PRELAUNCH_LEGAL_PREVIEW).toEqual(bundle);
    expect(Object.keys(bundle).sort()).toEqual([...LEGAL_DOCUMENT_SLUGS].sort());
    for (const doc of Object.values(bundle)) {
      expect(doc.title.length).toBeGreaterThan(0);
      expect(doc.body).toContain('PROVISIONAL INTERNAL TEST DOCUMENT');
      expect(doc.body).toContain('Public effective date: pending final release');
    }
  });
});

describe.skipIf(!url)('CG-01 internal publication and membership lifecycle (disposable only)', () => {
  const client = new Client({ connectionString: url });
  const db = buildDb(client);
  let author: string, reviewer: string;
  const run = randomUUID();
  let connected = false;
  async function actor(label: string) {
    return (await client.query<{ id: string }>(
      "insert into users(email,password_hash,full_name,status,platform_role) values($1,'unused',$2,'active','admin') returning id",
      [`cg01-${label}-${run}@example.test`, label])).rows[0]!.id;
  }
  beforeAll(async () => {
    if (!url || !['localhost','127.0.0.1'].includes(new URL(url).hostname)) throw new Error('CG-01 requires disposable loopback PostgreSQL');
    await client.connect(); connected = true;
    author = await actor('author'); reviewer = await actor('reviewer');
  });
  afterAll(async () => { if (connected) await client.end(); });

  it('publishes a synthetic Legal Center version, then exercises real join and material reacceptance in one rollback-only transaction', async () => {
    // All state changes roll back, including Legal Center publication and consent.
    const rollback = new Error('CG01_ROLLBACK');
    try {
      await db.transaction(async tx => {
        const service = new LegalDocumentService(tx as unknown as ReturnType<typeof buildDb>);
        const svc = new CommunityMembershipService(tx, SYNTHETIC_MEMBERSHIP_CONTROLS);
        const slug = 'community-participation-terms' as const;
        const previewSlug = 'legal-contact-notices' as const;
        const doc = { title: bundle[slug]!.title, body: 'SYNTHETIC CG01 TEST ONLY — ' + run };
        const preview = await service.createDraft(author, { slug: previewSlug, locale: 'en', jurisdiction: 'GLOBAL', title: bundle[previewSlug]!.title, body: bundle[previewSlug]!.body });
        await service.submit(preview.id, author);
        await service.approve(preview.id, reviewer, 'CG01 internal test only');
        await expect(service.publish(preview.id, reviewer, new Date().toISOString().slice(0,10))).rejects.toMatchObject({ code: 'LEGAL_STATE_CONFLICT' });
        // Use a separate slug for the synthetic lifecycle; the preview remains unpublished.
        const draft = await service.createDraft(author, { slug, locale: 'en', jurisdiction: 'GLOBAL', title: doc.title, body: doc.body });
        await service.submit(draft.id, author);
        await service.approve(draft.id, reviewer, 'CG01 disposable synthetic test only');
        await service.publish(draft.id, reviewer, new Date().toISOString().slice(0,10));
        expect((await service.getPublished(slug, 'en'))?.body).toBe(doc.body);
        // Pointer writes use the same transaction connection; no shared deployment or publication.
        const customer = await createRepositories(tx).customers.create({ phone: '+1557' + Math.floor(Math.random()*9e8), phoneVerifiedAt: new Date() });
        const publish = async (materialChange: boolean) => {
          const now = new Date().toISOString();
          const content = doc.body + (materialChange ? '\nSynthetic material revision.' : '');
          const p = { id: randomUUID(), purpose: 'community_membership' as const, version: 'synthetic-cg01-' + randomUUID(),
            approval: { status: 'approved' as const, reference: 'CG01 disposable synthetic test only', approvedAt: now },
            publishedAt: now, effectiveAt: now, materialChange,
            artifacts: [{ locale: 'en' as const, content, contentHash: await hashCommunityTermsContent(content) }], manifestHash: '' };
          p.manifestHash = await hashCommunityTermsManifest(p);
          // Use transaction-bound Drizzle SQL, never the production runtime role.
          await tx.execute(sql`insert into community_terms_publications(id,version,publication) values(${p.id},${p.version},${JSON.stringify(p)}::jsonb)`);
          await tx.execute(sql`update community_terms_current set publication_id=${p.id} where purpose='community_membership'`);
          return p;
        };
        const accept = async () => {
          const offer = await svc.getOffer(customer.id, 'en');
          if (!offer) throw new Error('missing offer');
          return svc.join(customer.id, { operation: offer.operation, consentAccepted: true, expectedPublicationId: offer.terms.publicationId,
            expectedTermsVersion: offer.terms.version, expectedTermsHash: offer.terms.manifestHash, expectedArtifactHash: offer.terms.contentHash,
            displayedLocale: 'en', expectedTransitionId: offer.transitionId, idempotencyKey: randomUUID() });
        };
        await publish(false);
        const joined = await accept();
        expect(joined.created).toBe(true);
        await tx.execute(sql`update community_point_accounts set points_balance=7 where customer_id=${customer.id}`);
        await new Promise(resolve => setTimeout(resolve, 20));
        await publish(true);
        expect(await communityActivityPaused(tx, customer.id)).toBe(true);
        const accepted = await accept();
        expect(accepted.membership.id).toBe(joined.membership.id);
        expect(accepted.account.pointsBalance).toBe(7);
        expect(await communityActivityPaused(tx, customer.id)).toBe(false);
        expect((await svc.leave(customer.id)).membership?.status).toBe('left');
        throw rollback;
      });
    } catch (error) { if (error !== rollback) throw error; }
  });
});
