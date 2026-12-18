import { URL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { CommunityMembershipService } from '../../src/community/community-membership.service';
import { publishPrelaunchCommunityTermsIfChanged, publishPrelaunchCommunityTerms } from '../../src/community/prelaunch-publication';
import { communityActivityPaused } from '../../src/community/community-terms-pause';
import { SYNTHETIC_MEMBERSHIP_CONTROLS } from '../helpers/community-consent-fixtures';

const url = process.env.DATABASE_URL;

/** CG-01J/K. The governed publisher is idempotent, provisional-only and never replaces a non-provisional publication. All state rolls back. */
describe.skipIf(!url)('CG-01J provisional Community publication (disposable, rollback-only)', () => {
  const client = new Client({ connectionString: url });
  const db = buildDb(client);
  let connected = false;
  beforeAll(async () => {
    if (!url || !['localhost', '127.0.0.1'].includes(new URL(url).hostname)) throw new Error('CG-01 requires disposable loopback PostgreSQL');
    await client.connect(); connected = true;
  });
  afterAll(async () => { if (connected) await client.end(); });

  const rollback = new Error('CG01J_ROLLBACK');
  const inRollback = async (fn: (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => Promise<void>) => {
    try { await db.transaction(async (tx) => { await fn(tx); throw rollback; }); } catch (e) { if (e !== rollback) throw e; }
  };

  it('publishes once, is idempotent, labels the approval as not legal approval, and lets an internal account join', async () => {
    await inRollback(async (tx) => {
      await tx.execute(sql`update community_terms_current set publication_id=null where purpose='community_membership'`);
      const first = await publishPrelaunchCommunityTermsIfChanged(tx);
      expect(first.status).toBe('published');
      expect(first.version).toMatch(/^internal-cg01-[a-f0-9]{12}$/);
      const again = await publishPrelaunchCommunityTermsIfChanged(tx);
      expect(again).toMatchObject({ status: 'unchanged', publicationId: first.status === 'published' ? first.publicationId : '' });
      const row = (await tx.execute<{ publication: { approval: { reference: string } } }>(sql`select publication from community_terms_publications where version=${first.version}`)).rows;
      expect(row).toHaveLength(1);
      expect(row[0]!.publication.approval.reference).toContain('NOT LEGAL APPROVAL');

      const svc = new CommunityMembershipService(tx, SYNTHETIC_MEMBERSHIP_CONTROLS);
      const customer = await createRepositories(tx).customers.create({ phone: '+1558' + Math.floor(Math.random() * 9e8), phoneVerifiedAt: new Date() });
      const offer = await svc.getOffer(customer.id, 'en');
      if (!offer) throw new Error('missing offer');
      expect(offer.terms.version).toBe(first.version);
      const joined = await svc.join(customer.id, { operation: offer.operation, consentAccepted: true, expectedPublicationId: offer.terms.publicationId,
        expectedTermsVersion: offer.terms.version, expectedTermsHash: offer.terms.manifestHash, expectedArtifactHash: offer.terms.contentHash,
        displayedLocale: 'en', expectedTransitionId: offer.transitionId, idempotencyKey: randomUUID() });
      expect(joined.created).toBe(true);
      expect(await communityActivityPaused(tx, customer.id)).toBe(false);
    });
  });

  it('refuses to replace a non-provisional publication', async () => {
    await inRollback(async (tx) => {
      await tx.execute(sql`update community_terms_current set publication_id=null where purpose='community_membership'`);
      const official = await publishPrelaunchCommunityTerms(tx, { version: 'internal-cg01-seed', materialChange: false });
      const copyId = randomUUID();
      await tx.execute(sql`insert into community_terms_publications(id,version,publication)
        select ${copyId}::uuid, 'v1-official', jsonb_set(jsonb_set(publication,'{version}','"v1-official"'),'{id}',to_jsonb(${copyId}::text)) from community_terms_publications where id=${official.id}`);
      await tx.execute(sql`update community_terms_current set publication_id=${copyId}::uuid where purpose='community_membership'`);
      await expect(publishPrelaunchCommunityTermsIfChanged(tx)).rejects.toThrow('Refusing to replace non-provisional publication');
    });
  });

  it('refuses content without the provisional label', async () => {
    await inRollback(async (tx) => {
      await expect(publishPrelaunchCommunityTerms(tx, { version: 'internal-cg01-x', materialChange: false, content: 'Final public terms' })).rejects.toThrow('Internal document label required');
    });
  });
});
