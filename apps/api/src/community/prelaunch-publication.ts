import { sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { hashCommunityTermsContent, hashCommunityTermsManifest } from './community-terms-authority';
import { COMMUNITY_TERMS_LOCK } from './community-consent.persistence';
import { PRELAUNCH_LEGAL_PREVIEW } from '../legal/prelaunch-legal-preview';

/**
 * Restricted pre-launch Community terms publisher (CG-01J). Intentionally NOT mounted as a Worker route: runtime roles stay read-only on
 * the Community registry. It is run only by the governed migrator workflow / script, or by tests on a disposable database. Every
 * publication it writes is labelled `internal-cg01-*` with an approval reference stating it is NOT legal approval, so provisional
 * acceptance is always distinguishable from acceptance of final public terms, and it refuses to replace any other publication.
 */
export async function publishPrelaunchCommunityTerms(
  tx: Db,
  input: { version: string; materialChange: boolean; content?: string; effectiveAt?: string },
) {
  if (!/^internal-cg01-[a-z0-9-]{1,70}$/.test(input.version)) throw new Error('Invalid internal version');
  const content = input.content ?? PRELAUNCH_LEGAL_PREVIEW['community-participation-terms'].body;
  if (!content.startsWith('PROVISIONAL INTERNAL TEST DOCUMENT')) throw new Error('Internal document label required');
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${COMMUNITY_TERMS_LOCK}, 0))`);
  // Refuse to replace a non-provisional publication, on any database.
  const current = await tx.execute<{ version: string | null }>(sql`
    select p.version from community_terms_current c
    left join community_terms_publications p on p.id=c.publication_id
    where c.purpose='community_membership' for update of c`);
  if (current.rows.length !== 1) throw new Error('Missing Community registry pointer');
  const prior = current.rows[0]!.version;
  if (prior && !prior.startsWith('internal-cg01-')) throw new Error('Refusing to replace non-provisional publication');
  const clock = await tx.execute<{ ts: string }>(sql`select clock_timestamp()::text as ts`);
  const now = new Date(clock.rows[0]!.ts).toISOString();
  const publication = {
    id: crypto.randomUUID(), purpose: 'community_membership' as const, version: input.version,
    approval: { status: 'approved' as const, reference: 'PRELAUNCH INTERNAL PROVISIONAL — NOT LEGAL APPROVAL', approvedAt: now },
    publishedAt: now, effectiveAt: input.effectiveAt ?? now, materialChange: input.materialChange,
    artifacts: [{ locale: 'en' as const, content, contentHash: await hashCommunityTermsContent(content) }],
    manifestHash: '',
  };
  publication.manifestHash = await hashCommunityTermsManifest(publication);
  await tx.execute(sql`insert into community_terms_publications(id,version,publication)
    values(${publication.id},${publication.version},${JSON.stringify(publication)}::jsonb)`);
  await tx.execute(sql`update community_terms_current set publication_id=${publication.id} where purpose='community_membership'`);
  return publication;
}

export type PrelaunchPublishResult =
  | { status: 'unchanged'; version: string; publicationId: string; contentHash: string }
  | { status: 'published'; version: string; publicationId: string; contentHash: string; materialChange: boolean };

/** Idempotent: publishes the current provisional Community terms only if the live internal publication does not already carry them. */
export async function publishPrelaunchCommunityTermsIfChanged(tx: Db, opts: { materialChange?: boolean } = {}): Promise<PrelaunchPublishResult> {
  const content = PRELAUNCH_LEGAL_PREVIEW['community-participation-terms'].body;
  const contentHash = await hashCommunityTermsContent(content);
  const current = await tx.execute<{ id: string | null; version: string | null; publication: { artifacts?: Array<{ locale: string; contentHash: string }> } | null }>(sql`
    select p.id, p.version, p.publication from community_terms_current c
    left join community_terms_publications p on p.id=c.publication_id where c.purpose='community_membership'`);
  const row = current.rows[0];
  if (row?.id && row.version?.startsWith('internal-cg01-') && row.publication?.artifacts?.some((a) => a.locale === 'en' && a.contentHash === contentHash)) {
    return { status: 'unchanged', version: row.version, publicationId: row.id, contentHash };
  }
  const materialChange = opts.materialChange ?? false;
  const published = await publishPrelaunchCommunityTerms(tx, { version: `internal-cg01-${contentHash.slice(0, 12)}`, materialChange, content });
  return { status: 'published', version: published.version, publicationId: published.id, contentHash, materialChange };
}
