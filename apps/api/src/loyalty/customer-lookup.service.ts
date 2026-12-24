import { hasVerifiedPhone } from '../lib/customer-verification';
import { LOOKUP_CANDIDATE_LIMIT, type LoyaltyResolvedActionDto, type LookupCandidateDto, type LookupCustomerResultDto } from '@echo-grid-feedback/shared-types';
import type { Bindings } from '../config/env';
import type { Repositories } from '../repositories';
import { AppError } from '../lib/errors';
import {
  signCustomerLookupToken,
  verifyCustomerLookupToken,
} from './customer-lookup-token';

/**
 * Cashier customer lookup by phone number (D-C2, docs/architecture/builds/CASHIER/DC2_CUSTOMER_LOOKUP_DESIGN.md).
 *
 * A lookup finds an ACTIVE member of the caller's own business by exact phone number and returns the minimum a
 * cashier needs: first name, masked phone, and the actions allowed. It never returns a customer id, loyalty
 * account id, email, birthday or full number, and it never creates a customer, membership or account. Every
 * miss (unknown number, not a member here, suspended customer or account) looks identical to the caller.
 *
 * Because a lookup identifies a customer WITHOUT the customer presenting anything, it is controlled by:
 *   - a short-lived signed token bound to business, staff user and customer (the only handle the cashier gets);
 *   - an audit row for every lookup, holding an HMAC of the phone and never the number itself;
 *   - a miss throttle (repeated misses lock lookups out for a few minutes);
 *   - daily caps on purchases recorded through a lookup, per cashier and per business;
 *   - no reward redemption through a lookup (redemption needs the customer's own code).
 * Limits are counted from audit_log, so no schema change is needed. The numbers below are starting estimates
 * for the owner to tune (decision D-C2-4).
 */
export const LOOKUP_MISS_LIMIT = 8;
export const LOOKUP_MISS_WINDOW_MS = 10 * 60 * 1000;
export const LOOKUP_PURCHASE_CAP_PER_STAFF = 40;
export const LOOKUP_PURCHASE_CAP_PER_BUSINESS = 200;
export const LOOKUP_PURCHASE_WINDOW_MS = 24 * 60 * 60 * 1000;

export const LOOKUP_AUDIT_HIT = 'loyalty.customer_lookup';
export const LOOKUP_AUDIT_MISS = 'loyalty.customer_lookup_miss';
/** HFR-11-R02: one audit row per progressive-recognition query (keyed hash of the prefix and the result count, never the number). */
export const LOOKUP_AUDIT_SUGGEST = 'loyalty.customer_lookup_suggest';
export const LOOKUP_SUGGEST_LIMIT = 60;
export const LOOKUP_SUGGEST_WINDOW_MS = 5 * 60 * 1000;
export const LOOKUP_PURCHASE_AUDIT = 'loyalty.purchase_recorded_via_lookup';

const NOT_FOUND_MESSAGE = 'No member found with this phone number.';
const EXPIRED_MESSAGE = 'This lookup has expired. Look the customer up again.';

type Secrets = Pick<Bindings, 'QR_TOKEN_SECRET' | 'QR_TOKEN_SECRET_PREVIOUS'>;
type LookupRepos = Pick<
  Repositories,
  'customers' | 'customerMemberships' | 'loyaltyAccounts' | 'auditLog'
>;

function toHex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function hmac(key: string | ArrayBuffer, message: string): Promise<ArrayBuffer> {
  const raw = typeof key === 'string' ? new TextEncoder().encode(key) : key;
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    raw,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return crypto.subtle.sign('HMAC', cryptoKey, new TextEncoder().encode(message));
}

/** Keyed hash of a phone number for the audit trail. Domain-separated from every other use of the secret. */
export async function phoneAuditHash(phone: string, secret: string): Promise<string> {
  const derived = await hmac(secret, 'customer-lookup-audit-v1');
  return toHex(await hmac(derived, phone));
}

/** "+15551234567" becomes "+•••••••4567": the last four digits only. */
export function maskPhone(phone: string): string {
  const digits = phone.replace(/^\+/, '');
  return `+${'•'.repeat(Math.max(0, digits.length - 4))}${digits.slice(-4)}`;
}

export class CustomerLookupService {
  constructor(
    private readonly repos: LookupRepos,
    private readonly secrets: Secrets,
    private readonly clock: () => number = () => Date.now(),
  ) {}

  /**
   * HFR-11-R02 progressive recognition. Returns at most `LOOKUP_CANDIDATE_LIMIT` ACTIVE members of THIS business whose phone starts with the typed prefix,
   * masked, each with a short-lived signed handle bound to this staff user and business. There is no global directory: a registered customer who has not
   * joined this business is indistinguishable from no match (fail closed, so a prefix cannot be used to enumerate the platform). Throttled per staff
   * user and audited per query; the prefix is stored only as a keyed hash.
   */
  async suggest(input: {
    prefix: string;
    businessId: string;
    staffUserId: string;
    ipAddress?: string | null;
    userAgent?: string | null;
    cashier?: { branchId: string | null } | undefined;
  }): Promise<LookupCandidateDto[]> {
    const since = new Date(this.clock() - LOOKUP_SUGGEST_WINDOW_MS);
    const used = await this.repos.auditLog.countSince({ action: LOOKUP_AUDIT_SUGGEST, since, businessId: input.businessId, actorUserId: input.staffUserId });
    if (used >= LOOKUP_SUGGEST_LIMIT) {
      throw new AppError('Too many searches. Wait a few minutes, or scan the customer’s QR code.', 429, 'LOOKUP_THROTTLED');
    }
    const rows = await this.repos.customerMemberships.listActiveByPhonePrefix(input.businessId, input.prefix, LOOKUP_CANDIDATE_LIMIT);
    const candidates: LookupCandidateDto[] = [];
    for (const row of rows) {
      if (!row.phone) continue;
      const first = row.fullName?.trim().split(/\s+/)[0];
      candidates.push({
        handle: await signCustomerLookupToken({ customerId: row.id, businessId: input.businessId, staffUserId: input.staffUserId }, this.secrets.QR_TOKEN_SECRET),
        phoneMasked: maskPhone(row.phone),
        displayName: first ? first : 'Member',
      });
    }
    await this.repos.auditLog.record({
      businessId: input.businessId,
      actorUserId: input.staffUserId,
      action: LOOKUP_AUDIT_SUGGEST,
      entityType: 'customer_lookup',
      entityId: null,
      metadata: { prefixHash: await phoneAuditHash(input.prefix, this.secrets.QR_TOKEN_SECRET), results: candidates.length, ...(input.cashier ? { client: 'cashier', branchId: input.cashier.branchId } : {}) },
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent ?? null,
    });
    return candidates;
  }

  async lookup(input: {
    phone: string;
    businessId: string;
    staffUserId: string;
    ipAddress?: string | null;
    userAgent?: string | null;
    /** Set when the request came from a cashier-scoped token (CASHIER-PWA-01 C7): marks the audit rows as cashier activity. */
    cashier?: { branchId: string | null } | undefined;
  }): Promise<LookupCustomerResultDto> {
    const since = new Date(this.clock() - LOOKUP_MISS_WINDOW_MS);
    const misses = await this.repos.auditLog.countSince({
      action: LOOKUP_AUDIT_MISS,
      since,
      businessId: input.businessId,
      actorUserId: input.staffUserId,
    });
    if (misses >= LOOKUP_MISS_LIMIT) {
      throw new AppError(
        'Too many lookups found no member. Wait a few minutes, or scan the customer’s QR code.',
        429,
        'LOOKUP_THROTTLED',
      );
    }

    const phoneHash = await phoneAuditHash(input.phone, this.secrets.QR_TOKEN_SECRET);
    const cashierMark = input.cashier ? { client: 'cashier', branchId: input.cashier.branchId } : {};
    // CUSTOMER-PHONE-01 (reverses #462): finding a member by phone does NOT require a verified phone. The match is
    // scoped to THIS business's own members (no global directory), the phone is masked, misses are throttled and
    // audited, and the result says whether the phone was ever verified so the cashier can confirm the name. A phone
    // match alone never authorizes a reward or redemption: the actions below carry no redemption, and each purchase
    // keeps its own authorization.
    //
    // Several customers may hold the same UNVERIFIED number, so the match is resolved among this business's active
    // members: one candidate is a hit; with several, the VERIFIED owner wins; any remaining tie is a miss (fail
    // closed: the cashier falls back to the customer's QR) and is indistinguishable from "not found".
    const holders = await this.repos.customers.listByPhone(input.phone);
    const members: Array<{
      customer: (typeof holders)[number];
      membership: NonNullable<Awaited<ReturnType<LookupRepos['customerMemberships']['findActive']>>>;
    }> = [];
    for (const holder of holders) {
      if (holder.status !== 'active') continue;
      const found = await this.repos.customerMemberships.findActive(holder.id, input.businessId);
      if (found) members.push({ customer: holder, membership: found });
    }
    const verifiedMembers = members.filter((m) => m.customer.phoneVerifiedAt);
    const chosen = verifiedMembers.length === 1 ? verifiedMembers[0] : members.length === 1 ? members[0] : undefined;
    const customer = chosen?.customer;
    const membership = chosen?.membership;
    const account =
      customer && membership
        ? await this.repos.loyaltyAccounts.findByCustomerAndBusiness(customer.id, input.businessId)
        : undefined;

    if (!customer || !membership || !account) {
      // CASHIER-CX-02A: a registered customer who has not joined THIS business is shown the existing "not a member yet" path instead of a miss. Only an
      // unambiguous single active holder qualifies; no name is returned, the attempt counts toward the miss throttle and is audited as a miss.
      const activeHolders = holders.filter((h) => h.status === 'active');
      const verifiedHolders = activeHolders.filter((h) => h.phoneVerifiedAt);
      const registered = verifiedHolders.length === 1 ? verifiedHolders[0] : activeHolders.length === 1 ? activeHolders[0] : undefined;
      if (registered && !membership) {
        await this.repos.auditLog.record({
          businessId: input.businessId,
          actorUserId: input.staffUserId,
          action: LOOKUP_AUDIT_MISS,
          entityType: 'customer_lookup',
          entityId: null,
          metadata: { phoneHash, nonMember: true, ...cashierMark },
          ipAddress: input.ipAddress ?? null,
          userAgent: input.userAgent ?? null,
        });
        return { lookupToken: null, displayName: '', phoneMasked: maskPhone(input.phone), phoneVerified: hasVerifiedPhone(registered), membershipStatus: 'none', actions: [] };
      }
      await this.repos.auditLog.record({
        businessId: input.businessId,
        actorUserId: input.staffUserId,
        action: LOOKUP_AUDIT_MISS,
        entityType: 'customer_lookup',
        entityId: null,
        metadata: { phoneHash, ...cashierMark },
        ipAddress: input.ipAddress ?? null,
        userAgent: input.userAgent ?? null,
      });
      throw new AppError(NOT_FOUND_MESSAGE, 404, 'MEMBER_NOT_FOUND');
    }

    await this.repos.auditLog.record({
      businessId: input.businessId,
      actorUserId: input.staffUserId,
      action: LOOKUP_AUDIT_HIT,
      entityType: 'customer_lookup',
      entityId: customer.id,
      metadata: { phoneHash, ...cashierMark },
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent ?? null,
    });

    const actions: LoyaltyResolvedActionDto[] = ['VIEW_ALLOWED_MEMBERSHIP_STATE'];
    if (account.status !== 'suspended') actions.push('VALIDATE_PURCHASE', 'GRANT_LOYALTY_PROGRESS');

    const firstName = customer.fullName?.trim().split(/\s+/)[0];
    return {
      lookupToken: await signCustomerLookupToken(
        {
          customerId: customer.id,
          businessId: input.businessId,
          staffUserId: input.staffUserId,
        },
        this.secrets.QR_TOKEN_SECRET,
      ),
      displayName: firstName ? firstName : 'Member',
      phoneMasked: maskPhone(input.phone),
      phoneVerified: hasVerifiedPhone(customer),
      membershipStatus: 'active',
      actions,
    };
  }

  /**
   * Re-verifies a lookup token at purchase time and returns the loyalty account to credit. Everything is checked
   * again (token, binding, customer, membership, account, caps), because a token alone never grants a purchase.
   */
  async resolvePurchaseTarget(input: {
    lookupToken: string;
    businessId: string;
    staffUserId: string;
  }): Promise<{ accountId: string }> {
    let payload;
    try {
      payload = await verifyCustomerLookupToken(
        input.lookupToken,
        this.secrets.QR_TOKEN_SECRET,
        this.secrets.QR_TOKEN_SECRET_PREVIOUS,
      );
    } catch {
      throw new AppError(EXPIRED_MESSAGE, 404, 'LOOKUP_EXPIRED');
    }
    if (payload.bid !== input.businessId || payload.uid !== input.staffUserId) {
      throw new AppError(EXPIRED_MESSAGE, 404, 'LOOKUP_EXPIRED');
    }

    const customer = await this.repos.customers.findById(payload.sub);
    const membership =
      customer && customer.status === 'active'
        ? await this.repos.customerMemberships.findActive(customer.id, input.businessId)
        : undefined;
    const account =
      customer && membership
        ? await this.repos.loyaltyAccounts.findByCustomerAndBusiness(customer.id, input.businessId)
        : undefined;
    if (!customer || !membership || !account || account.status === 'suspended') {
      throw new AppError(EXPIRED_MESSAGE, 404, 'LOOKUP_EXPIRED');
    }

    const since = new Date(this.clock() - LOOKUP_PURCHASE_WINDOW_MS);
    const [byStaff, byBusiness] = await Promise.all([
      this.repos.auditLog.countSince({
        action: LOOKUP_PURCHASE_AUDIT,
        since,
        businessId: input.businessId,
        actorUserId: input.staffUserId,
      }),
      this.repos.auditLog.countSince({
        action: LOOKUP_PURCHASE_AUDIT,
        since,
        businessId: input.businessId,
      }),
    ]);
    if (byStaff >= LOOKUP_PURCHASE_CAP_PER_STAFF || byBusiness >= LOOKUP_PURCHASE_CAP_PER_BUSINESS) {
      throw new AppError(
        'The limit for purchases entered by phone lookup has been reached. Scan the customer’s QR code instead.',
        429,
        'LOOKUP_PURCHASE_CAP_REACHED',
      );
    }
    return { accountId: account.id };
  }
}
