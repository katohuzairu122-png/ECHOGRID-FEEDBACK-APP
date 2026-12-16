import { and, eq, gt, isNull, or, sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import {
  b2bCommercialListings, b2bCommercialProfiles, b2bPartnerships, b2bParticipations, b2bTermsAcceptanceReceipts, b2bTermsVersions,
  businessPublicProfiles,
} from '../db/schema';
import { readVerificationStatus } from '../business-verification/business-verification.service';
import { isCommercialEntitled } from './b2b-commercial-entitlement';
import { B2bInquiriesService } from './b2b-inquiries.service';

export async function readB2bOverview(
  db: Database,
  input: { businessId: string; userId: string; catalogue: boolean; inquiries: boolean; canMessage: boolean },
) {
  const id = input.businessId;
  const [verification, plan, [participation], [publication], [partnerships], [terms]] = await Promise.all([
    readVerificationStatus(db, id),
    isCommercialEntitled(db, id),
    db.select({ status: b2bParticipations.status, termsVersionId: b2bParticipations.termsVersionId })
      .from(b2bParticipations).where(eq(b2bParticipations.businessId, id)).limit(1),
    db.select({ state: businessPublicProfiles.publicationState }).from(businessPublicProfiles).where(eq(businessPublicProfiles.businessId, id)).limit(1),
    db.select({ count: sql<number>`count(*)::int` }).from(b2bPartnerships).where(and(eq(b2bPartnerships.status, 'active'),
      or(eq(b2bPartnerships.businessAId, id), eq(b2bPartnerships.businessBId, id)))),
    db.select({ id: b2bTermsVersions.id, version: b2bTermsVersions.version }).from(b2bTermsVersions)
      .where(eq(b2bTermsVersions.state, 'active')).limit(1),
  ]);
  // B2B-ACTIVATION-01 (01D): a fresh, unconsumed acceptance of the active version means the business is waiting for platform enrollment.
  const [pendingReceipt] = terms ? await db.select({ id: b2bTermsAcceptanceReceipts.id }).from(b2bTermsAcceptanceReceipts)
    .where(and(eq(b2bTermsAcceptanceReceipts.businessId, id), eq(b2bTermsAcceptanceReceipts.termsVersionId, terms.id),
      isNull(b2bTermsAcceptanceReceipts.consumedAt), gt(b2bTermsAcceptanceReceipts.expiresAt, sql`now()`))).limit(1) : [];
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
    // B2B-ACTIVATION-01 (01D/01H): the facts each prerequisite step needs, so the workspace can say exactly what is missing and who acts.
    terms: {
      active: !!terms,
      version: terms?.version ?? null,
      acceptedCurrent: !!terms && participation?.termsVersionId === terms.id,
      awaitingEnrollment: !!pendingReceipt,
    },
    controls: { catalogue: input.catalogue, inquiries: input.inquiries },
  };
}
