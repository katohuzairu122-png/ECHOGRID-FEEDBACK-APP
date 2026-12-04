/**
 * CCP-04: digital loyalty card design (visual configuration only).
 *
 * A design describes how a card LOOKS. It carries no earning rule, balance, threshold, reward quantity or tier requirement: those stay in the
 * authoritative programme, reward and tier records, and the card shows them read-only. To keep that separation enforceable, a design
 * accepts only the keys listed here (any other key, such as `points` or `stampsRequired`, is refused), colours must be plain hex values,
 * images are references to business-owned stored assets (never URLs or inline data), and text colours must stay readable on their backgrounds.
 * Pure module: validation, contrast, and the publish gate. Storage, asset upload and rendering are separate groups.
 */

export const STAMP_ICONS = ['star', 'heart', 'coffee', 'scissors', 'dumbbell', 'cutlery', 'bag', 'gift', 'check', 'crown'] as const;
export type StampIcon = (typeof STAMP_ICONS)[number];
export const PROGRESS_STYLES = ['stamps_grid', 'progress_bar', 'ring'] as const;
export type ProgressStyle = (typeof PROGRESS_STYLES)[number];

/** OD-37: layout and typography choices. Presentation only; no rule, balance or threshold lives here. */
export const CARD_LAYOUTS = ['classic', 'banner', 'centered', 'split', 'compact'] as const;
export type CardLayout = (typeof CARD_LAYOUTS)[number];
export const CARD_TYPOGRAPHY = ['sans', 'serif', 'rounded', 'display'] as const;
export type CardTypography = (typeof CARD_TYPOGRAPHY)[number];

export interface CardDesign {
  /** Optional in stored/legacy designs; normalized to `classic` and `sans`. */
  layout: CardLayout;
  typography: CardTypography;
  /** Optional business-owned product/reward image (a `reward_image` asset). */
  productAssetId?: string;
  programmeName: string;
  logoAssetId?: string;
  backgroundColor: string;
  textColor: string;
  accentColor: string;
  stampIcon: StampIcon;
  /** Optional business-owned stored image for stamps; falls back to `stampIcon`. */
  earnedStampAssetId?: string;
  unearnedStampAssetId?: string;
  backgroundAssetId?: string;
  progressStyle: ProgressStyle;
  showTier: boolean;
  showRewardAvailability: boolean;
  showQr: boolean;
  /** Programme terms shown on the card. Plain text. */
  termsText: string;
}

export const CARD_DESIGN_KEYS = [
  'programmeName', 'logoAssetId', 'backgroundColor', 'textColor', 'accentColor', 'stampIcon', 'earnedStampAssetId', 'unearnedStampAssetId',
  'backgroundAssetId', 'productAssetId', 'layout', 'typography', 'progressStyle', 'showTier', 'showRewardAvailability', 'showQr', 'termsText',
] as const;

export const CARD_LIMITS = { nameMax: 40, termsMax: 600, minTextContrast: 4.5, minAccentContrast: 3 } as const;

export class CardDesignError extends Error {}

const HEX = /^#[0-9a-fA-F]{6}$/;
const ASSET = /^[A-Za-z0-9_-]{8,64}$/;
/** Control characters and the bidirectional override/isolate controls, which can disguise text. */
function hasControlOrBidi(text: string): boolean {
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    if ((code <= 0x1f && code !== 0x09 && code !== 0x0a && code !== 0x0d) || code === 0x7f || (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069)) return true;
  }
  return false;
}

function luminance(hex: string): number {
  const channel = (i: number) => {
    const c = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
}

/** WCAG contrast ratio between two #rrggbb colours (1 to 21). */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

function plainText(value: unknown, label: string, max: number, min = 0): string {
  if (typeof value !== 'string') throw new CardDesignError(`${label} must be text`);
  const text = value.trim();
  if (text.length < min || text.length > max) throw new CardDesignError(`${label} must be ${min} to ${max} characters`);
  if (hasControlOrBidi(text)) throw new CardDesignError(`${label} contains control or direction-override characters`);
  if (/<[^>]*>/.test(text) || /\bhttps?:\/\//i.test(text) || /^\s*data:/i.test(text)) throw new CardDesignError(`${label} must be plain text without markup or links`);
  return text;
}

/** Validates a design and returns its normalized form. Throws CardDesignError. Unknown keys are refused so rules and balances cannot ride along. */
export function validateCardDesign(input: Record<string, unknown>): CardDesign {
  const extra = Object.keys(input).filter((k) => !(CARD_DESIGN_KEYS as readonly string[]).includes(k));
  if (extra.length > 0) throw new CardDesignError(`not a visual setting: ${extra.join(', ')}`);

  const colour = (key: 'backgroundColor' | 'textColor' | 'accentColor') => {
    const v = input[key];
    if (typeof v !== 'string' || !HEX.test(v)) throw new CardDesignError(`${key} must be a #rrggbb colour`);
    return v.toLowerCase();
  };
  const asset = (key: string): string | undefined => {
    const v = input[key];
    if (v === undefined) return undefined;
    if (typeof v !== 'string' || !ASSET.test(v)) throw new CardDesignError(`${key} must be a stored asset reference, not a link or inline data`);
    return v;
  };
  const pick = <T extends string>(key: string, allowed: readonly T[]): T => {
    const v = input[key];
    if (typeof v !== 'string' || !(allowed as readonly string[]).includes(v)) throw new CardDesignError(`${key} is not an allowed choice`);
    return v as T;
  };
  const pickOr = <T extends string>(key: string, allowed: readonly T[], fallback: T): T => (input[key] === undefined ? fallback : pick(key, allowed));
  const flag = (key: string): boolean => {
    if (typeof input[key] !== 'boolean') throw new CardDesignError(`${key} must be true or false`);
    return input[key] as boolean;
  };

  const design: CardDesign = {
    layout: pickOr('layout', CARD_LAYOUTS, 'classic'),
    typography: pickOr('typography', CARD_TYPOGRAPHY, 'sans'),
    programmeName: plainText(input.programmeName, 'programmeName', CARD_LIMITS.nameMax, 1),
    backgroundColor: colour('backgroundColor'),
    textColor: colour('textColor'),
    accentColor: colour('accentColor'),
    stampIcon: pick('stampIcon', STAMP_ICONS),
    progressStyle: pick('progressStyle', PROGRESS_STYLES),
    showTier: flag('showTier'),
    showRewardAvailability: flag('showRewardAvailability'),
    showQr: flag('showQr'),
    termsText: plainText(input.termsText, 'termsText', CARD_LIMITS.termsMax),
  };
  for (const key of ['logoAssetId', 'earnedStampAssetId', 'unearnedStampAssetId', 'backgroundAssetId', 'productAssetId'] as const) {
    const v = asset(key);
    if (v !== undefined) design[key] = v;
  }
  if (contrastRatio(design.textColor, design.backgroundColor) < CARD_LIMITS.minTextContrast) {
    throw new CardDesignError(`text is not readable on the background (contrast must be at least ${CARD_LIMITS.minTextContrast}:1)`);
  }
  if (contrastRatio(design.accentColor, design.backgroundColor) < CARD_LIMITS.minAccentContrast) {
    throw new CardDesignError(`accent is not visible on the background (contrast must be at least ${CARD_LIMITS.minAccentContrast}:1)`);
  }
  return design;
}

export interface PublishCheck { ok: boolean; problems: string[] }

/**
 * Controlled publication gate. `ownedAssetIds` are the assets that belong to this business and passed upload checks; a design that references
 * any other asset (another tenant's, or a missing one) cannot be published. A suspended programme cannot publish a new card.
 */
export function checkPublishable(design: CardDesign, ownedAssetIds: ReadonlySet<string>, programmeStatus: 'draft' | 'active' | 'suspended' | 'ended'): PublishCheck {
  const problems: string[] = [];
  for (const id of [design.logoAssetId, design.earnedStampAssetId, design.unearnedStampAssetId, design.backgroundAssetId, design.productAssetId]) {
    if (id !== undefined && !ownedAssetIds.has(id)) problems.push(`asset ${id} does not belong to this business or is unavailable`);
  }
  if (programmeStatus === 'suspended' || programmeStatus === 'ended') problems.push(`a ${programmeStatus} programme cannot publish a card`);
  if (design.earnedStampAssetId !== undefined && design.unearnedStampAssetId === undefined) problems.push('an earned stamp image needs a matching unearned stamp image');
  return { ok: problems.length === 0, problems };
}
