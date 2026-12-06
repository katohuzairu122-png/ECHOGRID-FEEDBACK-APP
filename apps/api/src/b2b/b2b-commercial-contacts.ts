import { and, eq, isNull, or, gt, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/client';
import {
  auditLog, b2bCommercialContacts, b2bCommercialProfiles, b2bParticipations, b2bPartnerships,
  businessProfileRevisions, businessPublicProfiles, businesses, businessVerifications,
} from '../db/schema';
import { AppError } from '../lib/errors';
import { isCommercialEntitled, requireCommercialPair } from './b2b-commercial-entitlement';
import { requireNotCommerciallyBlocked } from './b2b-engagement-policy';
import { requireAuthoritativeB2bVerification } from './b2b-verification';

export const CONTACT_FIELDS = ['telephone', 'email', 'whatsapp', 'website', 'address'] as const;
export const emptyContacts = { telephone: null, email: null, whatsapp: null, website: null, address: null };
const e164 = z.string().trim().regex(/^\+[1-9]\d{6,14}$/);
const website = z.string().trim().max(1000).transform((raw, ctx) => {
  try {
    const url = new URL(raw);
    if (url.protocol === 'https:' && !url.username && !url.password && !url.port &&
        /^[a-z\d.-]+\.[a-z]{2,}$/i.test(url.hostname) && !/\.(?:local|internal|localhost)$/i.test(url.hostname)) return url.href;
  } catch {
    // A malformed or unsupported address must not become an HTML link.
  }
  ctx.addIssue({ code: 'custom', message: 'Only public HTTPS business websites are supported.' });
  return z.NEVER;
});
const consent = <T extends z.ZodType>(data: T) => z.discriminatedUnion('publish', [
  z.strictObject({ publish: z.literal(false) }),
  z.strictObject({ publish: z.literal(true), value: data }),
]);
export const contactSettingsSchema = z.strictObject({
  version: z.number().int().min(0).max(2_147_483_646),
  telephone: consent(e164),
  email: consent(z.string().trim().toLowerCase().max(254).email()),
  whatsapp: consent(e164),
  website: consent(website),
  address: consent(z.string().trim().min(1).max(250).refine((s) => !/[\p{Cc}\p{Cf}]/u.test(s))),
});

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
const noCard = () => new AppError('No published commercial contact card is available.', 404, 'B2B_NOT_FOUND');
const cardColumns = {
  telephone: b2bCommercialContacts.telephone,
  email: b2bCommercialContacts.email,
  whatsapp: b2bCommercialContacts.whatsapp,
  website: b2bCommercialContacts.website,
  address: b2bCommercialContacts.address,
};

export async function commercialParticipant(tx: Database | Tx, businessId: string, requireOptIn: boolean) {
  await requireAuthoritativeB2bVerification(tx, businessId);
  const [row] = await tx.select({ id: b2bParticipations.id }).from(b2bParticipations)
    .innerJoin(businesses, eq(businesses.id, b2bParticipations.businessId))
    .leftJoin(b2bCommercialProfiles, eq(b2bCommercialProfiles.businessId, businesses.id))
    .where(and(eq(b2bParticipations.businessId, businessId), eq(b2bParticipations.status, 'active'),
      eq(businesses.status, 'active'), isNull(businesses.deletedAt),
      requireOptIn ? eq(b2bCommercialProfiles.discoverable, true) : undefined)).limit(1);
  if (!row) throw noCard();
}

/** Resolves an opted-in, active, currently verified BDPN identity, never an account registration contact. */
export async function resolveCommercialPeer(tx: Tx, me: string, handle: string) {
  const now = new Date();
  const [peer] = await tx.select({ id: businesses.id, name: businesses.name })
    .from(businessPublicProfiles)
    .innerJoin(businesses, eq(businesses.id, businessPublicProfiles.businessId))
    .innerJoin(businessProfileRevisions, and(eq(businessProfileRevisions.id, businessPublicProfiles.publishedRevisionId),
      eq(businessProfileRevisions.businessId, businesses.id)))
    .innerJoin(b2bCommercialProfiles, eq(b2bCommercialProfiles.businessId, businesses.id))
    .innerJoin(b2bParticipations, eq(b2bParticipations.businessId, businesses.id))
    .innerJoin(businessVerifications, eq(businessVerifications.businessId, businesses.id))
    .where(and(eq(businessPublicProfiles.profileHandle, handle), sql`${businesses.id} <> ${me}`,
      eq(businessPublicProfiles.publicationState, 'published'), eq(businessProfileRevisions.status, 'approved'),
      eq(b2bCommercialProfiles.discoverable, true), eq(b2bParticipations.status, 'active'), eq(businesses.status, 'active'), isNull(businesses.deletedAt),
      eq(businessVerifications.state, 'verified'), sql`${businessVerifications.verifiedAt} IS NOT NULL`,
      or(isNull(businessVerifications.expiresAt), gt(businessVerifications.expiresAt, now)))).limit(1);
  if (!peer) throw noCard();
  return peer;
}

export class B2bCommercialContactsService {
  constructor(private readonly db: Database, private readonly respectBlocks = false) {}

  async own(businessId: string) {
    const [row] = await this.db.select({ ...cardColumns, version: b2bCommercialContacts.version })
      .from(b2bCommercialContacts).where(eq(b2bCommercialContacts.businessId, businessId)).limit(1);
    return row ?? { ...emptyContacts, version: 0 };
  }

  async publish(businessId: string, userId: string, input: z.infer<typeof contactSettingsSchema>) {
    const data = { ...emptyContacts } as Record<(typeof CONTACT_FIELDS)[number], string | null>;
    for (const field of CONTACT_FIELDS) {
      const value = input[field];
      data[field] = value.publish ? value.value : null;
    }
    return this.db.transaction(async (tx) => {
      const [profile] = await tx.select({ id: b2bCommercialProfiles.businessId }).from(b2bCommercialProfiles)
        .where(eq(b2bCommercialProfiles.businessId, businessId)).limit(1);
      if (!profile) throw new AppError('Set up your commercial profile first.', 409, 'B2B_PROFILE_REQUIRED');
      if (CONTACT_FIELDS.some((field) => data[field] !== null)) {
        if (!(await isCommercialEntitled(tx, businessId))) throw new AppError('Your plan does not include this feature.', 403, 'ENTITLEMENT_REQUIRED');
        await commercialParticipant(tx, businessId, false);
      }
      const now = new Date();
      const rows = input.version === 0
        ? await tx.insert(b2bCommercialContacts).values({ businessId, ...data, publishedBy: userId, updatedAt: now }).onConflictDoNothing().returning()
        : await tx.update(b2bCommercialContacts).set({ ...data, publishedBy: userId, updatedAt: now, version: input.version + 1 })
          .where(and(eq(b2bCommercialContacts.businessId, businessId), eq(b2bCommercialContacts.version, input.version))).returning();
      const row = rows[0];
      if (!row) throw new AppError('Contact consent changed. Reload and try again.', 409, 'B2B_CONTACT_VERSION_CONFLICT');
      await tx.insert(auditLog).values({
        actorUserId: userId, businessId, action: 'b2b.commercial_contact_consent', entityType: 'b2b_commercial_contact', entityId: businessId,
        metadata: { version: row.version, publishedFields: CONTACT_FIELDS.filter((field) => data[field] !== null) },
      });
      return { ...data, version: row.version };
    });
  }

  async readPartner(businessId: string, partnershipId: string) {
    if (!(await isCommercialEntitled(this.db, businessId))) throw new AppError('Your plan does not include this feature.', 403, 'ENTITLEMENT_REQUIRED');
    const [row] = await this.db.select({ handle: businessPublicProfiles.profileHandle })
      .from(b2bPartnerships)
      .innerJoin(businessPublicProfiles, eq(businessPublicProfiles.businessId, sql<string>`CASE
        WHEN ${b2bPartnerships.businessAId} = ${businessId} THEN ${b2bPartnerships.businessBId} ELSE ${b2bPartnerships.businessAId} END`))
      .where(and(eq(b2bPartnerships.id, partnershipId), eq(b2bPartnerships.status, 'active'),
        or(eq(b2bPartnerships.businessAId, businessId), eq(b2bPartnerships.businessBId, businessId)))).limit(1);
    if (!row) throw noCard();
    return this.read(businessId, row.handle);
  }

  async read(businessId: string, handle: string) {
    return this.db.transaction(async (tx) => {
      if (!(await isCommercialEntitled(tx, businessId))) throw new AppError('Your plan does not include this feature.', 403, 'ENTITLEMENT_REQUIRED');
      await commercialParticipant(tx, businessId, false);
      const peer = await resolveCommercialPeer(tx, businessId, handle);
      await requireCommercialPair(tx, businessId, peer.id);
      if (this.respectBlocks) await requireNotCommerciallyBlocked(tx, businessId, peer.id);
      const [card] = await tx.select(cardColumns).from(b2bCommercialContacts)
        .where(eq(b2bCommercialContacts.businessId, peer.id)).for('share').limit(1);
      if (!card || !CONTACT_FIELDS.some((field) => card[field] !== null)) throw noCard();
      return card;
    });
  }
}
