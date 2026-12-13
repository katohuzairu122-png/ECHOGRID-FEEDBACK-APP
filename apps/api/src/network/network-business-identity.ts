import { sql, type SQL } from 'drizzle-orm';

/**
 * MEDIA-FINAL-01A (MEDIA-D1/D2): the ONE place that reads a business's publisher identity for Community publishing. A post never carries an identity
 * of its own: the name, logo and verified status all come from the business's authoritative records.
 *
 * - logo: the ready `profile_logo` asset of the business's CURRENTLY PUBLISHED profile revision (the same rule as the public profile and inbox). Never a draft,
 *   never another business's asset. The web resolves the opaque asset id to a URL only when public media is bound; otherwise it shows the initials fallback.
 * - verified: the platform-administered `business_verifications` row is `verified` and unexpired right now (OD-33). Payment, plan or profile completeness never
 *   confer it, and nothing here can set it.
 */
export const publishedLogoAssetIdSql = (businessId: SQL): SQL => sql`(
  select a.id from business_public_profiles pp
    join business_profile_revisions pr on pr.id = pp.published_revision_id and pr.business_id = pp.business_id
    join business_profile_revision_presentation pres on pres.revision_id = pr.id and pres.business_id = pp.business_id
    join business_assets a on a.id = pres.logo_asset_id and a.business_id = pp.business_id and a.status = 'ready' and a.kind = 'profile_logo'
   where pp.business_id = ${businessId} and pp.publication_state = 'published')`;

export const verifiedBusinessSql = (businessId: SQL): SQL => sql`exists (
  select 1 from business_verifications v
   where v.business_id = ${businessId} and v.state = 'verified' and v.verified_at is not null and (v.expires_at is null or v.expires_at > now()))`;

export type BusinessIdentity = { logoAssetId: string | null; verified: boolean };
