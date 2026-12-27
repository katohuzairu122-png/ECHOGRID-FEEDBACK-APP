import { z } from 'zod';

/**
 * TENTASHIP-D12: Tentaship Starter Loyalty. A beginner-friendly, guided way to start the EXISTING spend-and-earn programme (LP-03) with one
 * points-redeemed reward. It is not a second engine: the programme goes through the existing validation and activation, the reward through the
 * existing reward service. Pure constants, one schema and one deterministic estimate; no clock and no I/O.
 *
 * Owner-approved policies (D12): default earning 1 point per currency unit; default reward threshold 100 points; reward type and value chosen by the
 * merchant; every starter parameter editable before activation; creating a programme is free; rewards are funded entirely by the issuing merchant;
 * points have no automatic cash value and no cross-business redemption rights; explicit merchant acceptance before activation.
 */
export const STARTER_DEFAULTS = Object.freeze({ pointsPerCurrencyUnit: '1', pointsPerCheckin: 0, rewardThresholdPoints: 100 });

/** Identifies the approved acceptance wording below. A change to the wording is a new version, never an edit of this one. */
export const STARTER_COST_ACCEPTANCE_VERSION = 'tentaship-starter-cost-acceptance-v1' as const;

/**
 * The Owner-approved merchant cost acceptance wording, VERBATIM (D12). It is shown unchanged in every language until an approved translation exists;
 * it is never paraphrased, shortened or machine-translated.
 */
export const STARTER_COST_ACCEPTANCE_WORDING =
  'Creating a loyalty programme is free. Your business is responsible for the cost of rewards you offer. Tentaship does not fund, reimburse or guarantee those rewards. Review your earning rules and reward costs before activating your programme.';

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
export const STARTER_STEPS = ['earning', 'reward', 'identity', 'costs', 'preview', 'activate'] as const;
export type StarterStep = (typeof STARTER_STEPS)[number];
/** D12-MASTER-R01: the programme identity. Defaults come from the business; the card-design module re-validates (allowlist, contrast, owned asset). */
function luminance(hex: string): number {
  const channel = (i: number) => { const v = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
}
/** WCAG contrast ratio between two #rrggbb colours (the same rule as the card-design module). */
export function colourContrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
export const STARTER_MIN_TEXT_CONTRAST = 4.5;
export const STARTER_MIN_ACCENT_CONTRAST = 3;

export const starterIdentitySchema = z.strictObject({
  programmeName: z.string().trim().min(1).max(40),
  backgroundColor: hex,
  textColor: hex,
  accentColor: hex,
  /** A ready, business-owned card logo asset (the existing asset service); absent keeps the inherited business identity. */
  logoAssetId: z.uuid().optional(),
}).refine((v) => colourContrast(v.textColor, v.backgroundColor) >= STARTER_MIN_TEXT_CONTRAST && colourContrast(v.accentColor, v.backgroundColor) >= STARTER_MIN_ACCENT_CONTRAST, { message: 'contrast' });
export type StarterIdentity = z.infer<typeof starterIdentitySchema>;

/** The default customer-facing programme name from the business name, within the 40-character card-design limit. */
export function defaultProgrammeName(businessName: string, suffix = 'Rewards'): string {
  const room = 40 - suffix.length - 1;
  const base = businessName.trim().slice(0, Math.max(1, room)).trim();
  return base ? `${base} ${suffix}` : suffix;
}

export const starterSetupSchema = z.strictObject({
  /** The stage the merchant is on; remembered with the draft so a resume lands on the exact unfinished stage. */
  step: z.enum(STARTER_STEPS).optional(),
  identity: starterIdentitySchema.optional(),
  /** Exact decimal text (the LP-03 rule); validated again by the programme engine. */
  pointsPerCurrencyUnit: z.string().trim().min(1).max(20),
  pointsPerCheckin: z.number().int().min(0).max(100_000).default(0),
  reward: z.strictObject({
    name: z.string().trim().min(1).max(100),
    description: z.string().trim().max(1000).optional(),
    /** The reward eligibility threshold: points a customer spends to redeem it. */
    pointsCost: z.number().int().positive().max(1_000_000),
  }),
  /** The merchant's OWN estimate of what one reward costs them. Used for the estimate only and kept in the audit record; never a platform figure. */
  estimatedRewardCost: z.number().positive().max(1_000_000).optional(),
  /** false saves an inactive draft (programme and reward); true activates and needs `acceptCosts`. */
  activate: z.boolean().default(false),
  acceptCosts: z.literal(STARTER_COST_ACCEPTANCE_VERSION).optional(),
});
export type StarterSetupInput = z.infer<typeof starterSetupSchema>;

export interface StarterCostEstimate {
  /** Spend, in currency units, after which a customer earning at the stated rate reaches the threshold. Null when the rate is not a positive number. */
  spendToEarnReward: number | null;
  /** The merchant's own per-reward cost, echoed back. Null when not stated. */
  rewardCost: number | null;
  /** rewardCost as a percentage of spendToEarnReward. Null unless both are known. An ESTIMATE of the merchant's own cost, never a platform charge. */
  rewardCostPercentOfSpend: number | null;
}

/** Deterministic estimate for the cost-review step. Every figure is the merchant's own arithmetic on the merchant's own inputs. */
export function estimateStarterCosts(input: { pointsPerCurrencyUnit: string; rewardThresholdPoints: number; rewardCost?: number | undefined }): StarterCostEstimate {
  const rate = /^\d{1,9}(\.\d{1,9})?$/.test(input.pointsPerCurrencyUnit.trim()) ? Number(input.pointsPerCurrencyUnit) : 0;
  const spend = rate > 0 && input.rewardThresholdPoints > 0 ? input.rewardThresholdPoints / rate : null;
  const cost = input.rewardCost !== undefined && input.rewardCost > 0 ? input.rewardCost : null;
  return {
    spendToEarnReward: spend,
    rewardCost: cost,
    rewardCostPercentOfSpend: spend !== null && cost !== null ? (cost / spend) * 100 : null,
  };
}

/** D12-MASTER-R01: the seven preset programme palettes (primary background, readable text, accent). Each is checked against the card-design contrast rules by a test. */
export const STARTER_PALETTES = [
  { key: 'brown', backgroundColor: '#7b4a2d', textColor: '#ffffff', accentColor: '#f3c98b' },
  { key: 'navy', backgroundColor: '#1e3a5f', textColor: '#ffffff', accentColor: '#8ec5ff' },
  { key: 'green', backgroundColor: '#1f6b45', textColor: '#ffffff', accentColor: '#a7e8c3' },
  { key: 'red', backgroundColor: '#a61e2d', textColor: '#ffffff', accentColor: '#ffc9ce' },
  { key: 'purple', backgroundColor: '#5b2a86', textColor: '#ffffff', accentColor: '#e1c6ff' },
  { key: 'black', backgroundColor: '#111827', textColor: '#ffffff', accentColor: '#fbbf24' },
  { key: 'teal', backgroundColor: '#0f6b6b', textColor: '#ffffff', accentColor: '#8fe3e3' },
] as const;
export type StarterPaletteKey = (typeof STARTER_PALETTES)[number]['key'];
