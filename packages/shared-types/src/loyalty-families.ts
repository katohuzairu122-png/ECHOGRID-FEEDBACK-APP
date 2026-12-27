import { isProgramAvailable, type LoyaltyProgramType } from './loyalty-programs';

/**
 * TENTASHIP D12-MASTER-R01 (M02/M03): the eight approved loyalty FAMILIES, a classification layer over the existing LP-01..LP-08 programme types.
 * It never replaces or renumbers them (identifiers stay for compatibility). A family is NOT a backend implementation: Starter Loyalty is the
 * default configuration template of the Points family, not a ninth family. Reward types (free item, discount, voucher), progress
 * representations (stamps) and eligibility rules are not families. Availability is derived from the live programme availability or the
 * existing module, never asserted here, and a family without a runtime is `unavailable` with the gate that blocks it (it is never enabled by this table).
 */
export const LOYALTY_FAMILIES = ['frequency', 'points', 'tiered', 'cashback', 'subscription', 'referral', 'achievement', 'coalition'] as const;
export type LoyaltyFamily = (typeof LOYALTY_FAMILIES)[number];

/** Why a family cannot be selected. `NO_RUNTIME` = nothing implemented; the others name the Owner or infrastructure gate. */
export type FamilyGate = 'NO_RUNTIME' | 'NEEDS_OWNER_DECISION' | 'NEEDS_PAYMENT_INFRASTRUCTURE' | 'NEEDS_ITEM_LEVEL_EVIDENCE';

export type FamilyEntry =
  | { readonly kind: 'starter' }
  | { readonly kind: 'programme'; readonly type: LoyaltyProgramType }
  | { readonly kind: 'module'; readonly href: string };

export interface FamilyDefinition {
  readonly family: LoyaltyFamily;
  /** Existing programme types classified into this family (identifiers preserved). */
  readonly programmeTypes: readonly LoyaltyProgramType[];
  /** Where a merchant starts this family when it is available. */
  readonly entry?: FamilyEntry;
  /** The gate that blocks the family when there is no entry. */
  readonly gate?: FamilyGate;
}

export const LOYALTY_FAMILY_DEFINITIONS: readonly FamilyDefinition[] = [
  // LP-01 stamp card is a progress representation of Frequency; LP-05 streaks are visit-frequency; LP-08 (product-specific) stays gated on item-level evidence.
  { family: 'frequency', programmeTypes: ['LP-01', 'LP-05', 'LP-08'], entry: { kind: 'programme', type: 'LP-01' } },
  // LP-02 fixed points, LP-03 spend-and-earn (the Starter template) and LP-06 off-peak bonus points are earning conditions of Points.
  { family: 'points', programmeTypes: ['LP-02', 'LP-03', 'LP-06'], entry: { kind: 'starter' } },
  // Tiers are an existing module (loyalty_tiers), not an LP programme type.
  { family: 'tiered', programmeTypes: [], entry: { kind: 'module', href: '/dashboard/loyalty/tiers' } },
  { family: 'cashback', programmeTypes: [], gate: 'NEEDS_OWNER_DECISION' },
  { family: 'subscription', programmeTypes: [], gate: 'NEEDS_PAYMENT_INFRASTRUCTURE' },
  { family: 'referral', programmeTypes: [], gate: 'NO_RUNTIME' },
  // LP-04 milestones and LP-07 missions are milestone/challenge mechanisms.
  { family: 'achievement', programmeTypes: ['LP-04', 'LP-07'], entry: { kind: 'programme', type: 'LP-04' } },
  { family: 'coalition', programmeTypes: [], gate: 'NEEDS_OWNER_DECISION' },
] as const;

export type FamilyAvailability = { available: true; entry: FamilyEntry } | { available: false; gate: FamilyGate };

/** The family a programme type belongs to (every LP type is classified exactly once). */
export function familyOfProgramme(type: LoyaltyProgramType): LoyaltyFamily {
  const found = LOYALTY_FAMILY_DEFINITIONS.find((d) => d.programmeTypes.includes(type));
  if (!found) throw new Error(`Unclassified programme type ${type}`);
  return found.family;
}

/** Availability is derived: an entry exists only when its underlying programme is available; otherwise the family is gated, never enabled. */
export function familyAvailability(family: LoyaltyFamily): FamilyAvailability {
  const def = LOYALTY_FAMILY_DEFINITIONS.find((d) => d.family === family)!;
  if (def.entry && (def.entry.kind !== 'programme' || isProgramAvailable(def.entry.type))) return { available: true, entry: def.entry };
  if (def.gate) return { available: false, gate: def.gate };
  return { available: false, gate: 'NEEDS_ITEM_LEVEL_EVIDENCE' };
}
