import { and, eq, or, sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import {
  b2bCommercialListings, b2bCommercialProfiles, b2bPartnerships, b2bParticipations, businessPublicProfiles,
} from '../db/schema';
import { readVerificationStatus } from '../business-verification/business-verification.service';
import { isCommercialEntitled } from './b2b-commercial-entitlement';
import { B2bInquiriesService } from './b2b-inquiries.service';

export async function readB2bOverview(
  db: Database,
  input: { businessId: string; userId: string; catalogue: boolean; inquiries: boolean; canMessage: boolean },
) {
  const id = input.businessId;
  const [verification, plan, [participation], [publication], [partnerships]] = await Promise.all([
    readVerificationStatus(db, id),
    isCommercialEntitled(db, id),
    db.select({ status: b2bParticipations.status }).from(b2bParticipations).where(eq(b2bParticipations.businessId, id)).limit(1),
    db.select({ state: businessPublicProfiles.publicationState }).from(businessPublicProfiles).where(eq(businessPublicProfiles.businessId, id)).limit(1),
    db.select({ count: sql<number>`count(*)::int` }).from(b2bPartnerships).where(and(eq(b2bPartnerships.status, 'active'),
      or(eq(b2bPartnerships.businessAId, id), eq(b2bPartnerships.businessBId, id)))),
  ]);
  const [commercialProfile, listings] = input.catalogue ? await Promise.all([
    db.select({ discoverable: b2bCommercialProfiles.discoverable, classifications: b2bCommercialProfiles.classifications })
      .from(b2bCommercialProfiles).where(eq(b2bCommercialProfiles.businessId, id)).limit(1),
    db.select({ kind: b2bCommercialListings.kind, count: sql<number>`count(*)::int` }).from(b2bCommercialListings)
      .where(and(eq(b2bCommercialListings.businessId, id), eq(b2bCommercialListings.status, 'published'))).groupBy(b2bCommercialListings.kind),
  ]) : [null, null] as const;
  const complete = !!(publication?.state === 'published' && commercialProfile?.[0]?.classifications.length);
  const metrics = input.inquiries && input.canMessage && plan && verification.state === 'verified' && participation?.status === 'active'
    ? await new B2bInquiriesService(db).totals(id, input.userId)
    : null;
  return {
    participation: participation?.status ?? 'not_enrolled',
    verification: verification.state,
    profilePublished: publication?.state === 'published',
    profileConfigured: input.catalogue ? complete : null,
    discoverability: input.catalogue ? commercialProfile?.[0]?.discoverable === true : null,
    fullCommercialAccess: plan,
    publishedListings: listings?.reduce((n, row) => n + row.count, 0) ?? null,
    activePartnerships: partnerships?.count ?? 0,
    communications: metrics,
  };
}
