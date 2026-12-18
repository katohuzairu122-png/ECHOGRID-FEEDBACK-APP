import { sql } from 'drizzle-orm';
import type { Db } from '../../src/db/client';
import { hashCommunityTermsContent, hashCommunityTermsManifest } from '../../src/community/community-terms-authority';
import { COMMUNITY_TERMS_LOCK } from '../../src/community/community-consent.persistence';
import { PRELAUNCH_LEGAL_PREVIEW } from '../../src/legal/prelaunch-legal-preview';

/**
 * Restricted rehearsal publisher. It is intentionally not mounted as a Worker
 * route: runtime roles remain read-only on the Community registry.
 * The caller must use an isolated disposable PostgreSQL database.
 */
export async function publishPrelaunchCommunityTerms(
  tx: Db,
  input: { version: string; materialChange: boolean; content?: string },
) {
  if (!/^internal-cg01-[a-z0-9-]{1,70}$/.test(input.version)) throw new Error('Invalid internal version');
  const content = input.content ?? PRELAUNCH_LEGAL_PREVIEW['community-participation-terms'].body;
  if (!content.startsWith('PROVISIONAL INTERNAL TEST DOCUMENT')) throw new Error('Internal document label required');
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${COMMUNITY_TERMS_LOCK}, 0))`);
  // Refuse to replace a non-rehearsal publication, even on an isolated database.
  const current = await tx.execute<{ version: string | null }>(sql`
    select p.version from community_terms_current c
    left join community_terms_publications p on p.id=c.publication_id
    where c.purpose='community_membership' for update of c`);
  if (current.rows.length !== 1) throw new Error('Missing Community registry pointer');
  const prior = current.rows[0]!.version;
  if (prior && !prior.startsWith('internal-cg01-')) throw new Error('Refusing to replace non-rehearsal publication');
  const clock = await tx.execute<{ ts: string }>(sql`select clock_timestamp()::text as ts`);
  const now = new Date(clock.rows[0]!.ts).toISOString();
  const publication = {
    id: crypto.randomUUID(), purpose: 'community_membership' as const, version: input.version,
    approval: { status: 'approved' as const, reference: 'CG01 INTERNAL REHEARSAL ONLY — NOT LEGAL APPROVAL', approvedAt: now },
    publishedAt: now, effectiveAt: now, materialChange: input.materialChange,
    artifacts: [{ locale: 'en' as const, content, contentHash: await hashCommunityTermsContent(content) }],
    manifestHash: '',
  };
  publication.manifestHash = await hashCommunityTermsManifest(publication);
  await tx.execute(sql`insert into community_terms_publications(id,version,publication)
    values(${publication.id},${publication.version},${JSON.stringify(publication)}::jsonb)`);
  await tx.execute(sql`update community_terms_current set publication_id=${publication.id} where purpose='community_membership'`);
  return publication;
}
