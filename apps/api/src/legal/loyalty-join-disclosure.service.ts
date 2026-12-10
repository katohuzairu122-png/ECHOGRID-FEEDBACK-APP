import { programmeCardView, type ProgrammeCardView } from '@echo-grid-feedback/shared-types';
import { and, eq, inArray } from 'drizzle-orm';
import type { Database } from '../db/client';
import { loyaltyRewards, type LegalLocale } from '../db/schema';
import { createRepositories } from '../repositories';
import { AppError } from '../lib/errors';
import { resolveActiveProgramme } from '../loyalty/programs/program.service';
import type { LegalAcceptanceService } from './legal-acceptance.service';

/**
 * LEGAL-CENTER-01E: programme-specific disclosure shown, and recorded, when a customer joins one business's loyalty programme.
 *
 * It is a FACTUAL presentation of data the platform already holds: the business identity, the business's ACTIVE programme (type, version and its
 * public terms from the immutable version row, including any expiry) and the published global Terms and Privacy versions. It writes no legal text.
 * What the customer was shown is pinned by a digest; the join records that digest and the identifiers in the EXISTING join_loyalty grant metadata
 * (no new ledger, no migration, the existing consent wording and `consentVersion` unchanged).
 *
 * Inert unless `LOYALTY_JOIN_DISCLOSURE_ENABLED` is exactly "true": with the gate off, the join behaves exactly as before and nothing extra is recorded.
 */
type Db = Database | Parameters<Parameters<Database['transaction']>[0]>[0];

export const isLoyaltyJoinDisclosureEnabled = (env: { LOYALTY_JOIN_DISCLOSURE_ENABLED?: string | undefined }): boolean => env.LOYALTY_JOIN_DISCLOSURE_ENABLED === 'true';

export type JoinDisclosure = {
  business: { id: string; name: string };
  /** null: the business has no active programme (it earns under its original settings, or none is configured yet). */
  programme: { type: string; version: number; legacy: boolean; view: ProgrammeCardView | null; expiryDays: number | null; rewardNames: Record<string, string> } | null;
  /** The published global versions the customer can read; null while nothing is published (then no terms are claimed). */
  terms: { termsVersionId: string; termsVersionNo: number; privacyVersionId: string; privacyVersionNo: number } | null;
  digest: string;
};

export type JoinDisclosureRecord = {
  digest: string; programmeId: string | null; programmeType: string | null; programmeVersion: number | null;
  termsVersionId: string | null; privacyVersionId: string | null; locale: LegalLocale;
};

const required = () => new AppError('Review the programme details before joining.', 422, 'JOIN_DISCLOSURE_REQUIRED');
const stale = () => new AppError('The programme details changed. Review them and try again.', 409, 'JOIN_DISCLOSURE_STALE');

/** Key-sorted JSON so the digest never depends on property order. */
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${stable(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

async function sha256Hex(text: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export class LoyaltyJoinDisclosureService {
  constructor(private readonly db: Db, private readonly options: { enabled: boolean; legal: LegalAcceptanceService }) {}

  get enabled(): boolean { return this.options.enabled; }

  /** What the join screen presents, or null when the gate is off or the business is not joinable. */
  async build(businessId: string, locale: LegalLocale): Promise<{ disclosure: JoinDisclosure; record: JoinDisclosureRecord } | null> {
    if (!this.options.enabled) return null;
    const business = await createRepositories(this.db).businesses.findById(businessId);
    if (!business || business.status !== 'active') return null;
    const resolved = await resolveActiveProgramme(this.db, businessId);
    const requirements = await this.options.legal.requirements(locale);
    const terms = requirements.terms && requirements.privacy
      ? { termsVersionId: requirements.terms.versionId, termsVersionNo: requirements.terms.versionNo, privacyVersionId: requirements.privacy.versionId, privacyVersionNo: requirements.privacy.versionNo }
      : null;
    let programme: JoinDisclosure['programme'] = null;
    let programmeId: string | null = null;
    let config: Record<string, unknown> | null = null;
    if (resolved.kind === 'programme') {
      programmeId = resolved.programId; config = resolved.config;
      const expiry = resolved.config.stampExpiryDays;
      const view = programmeCardView(resolved.type, resolved.config, {}, business.defaultCurrency, new Date());
      // Reward names the card refers to by id (same lookup the public profile uses); names are display only and are not part of the digest.
      const rewardIds = JSON.stringify(view).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi) ?? [];
      const rewards = rewardIds.length === 0 ? [] : await this.db.select({ id: loyaltyRewards.id, name: loyaltyRewards.name }).from(loyaltyRewards)
        .where(and(eq(loyaltyRewards.businessId, businessId), inArray(loyaltyRewards.id, rewardIds)));
      programme = {
        type: resolved.type, version: resolved.version, legacy: resolved.legacy,
        view, expiryDays: typeof expiry === 'number' ? expiry : null,
        rewardNames: Object.fromEntries(rewards.map((r) => [r.id, r.name])),
      };
    }
    const digest = await sha256Hex(stable({ businessId, programmeId, programmeVersion: programme?.version ?? null, config, terms }));
    return {
      disclosure: { business: { id: business.id, name: business.name }, programme, terms, digest },
      record: {
        digest, programmeId, programmeType: programme?.type ?? null, programmeVersion: programme?.version ?? null,
        termsVersionId: terms?.termsVersionId ?? null, privacyVersionId: terms?.privacyVersionId ?? null, locale,
      },
    };
  }

  /** Server-side enforcement at join: the customer must have seen the CURRENT disclosure. Returns what to record; null while the gate is off. */
  async assertCurrent(businessId: string, locale: LegalLocale, submittedDigest: string | undefined): Promise<JoinDisclosureRecord | null> {
    if (!this.options.enabled) return null;
    const built = await this.build(businessId, locale);
    if (!built) return null;
    if (!submittedDigest) throw required();
    if (submittedDigest !== built.disclosure.digest) throw stale();
    return built.record;
  }
}
