/** CONT-01: web-side types and form handling for the loyalty card designer. Validation authority is the API (/loyalty-card-designs); this only shapes input. */
export const STAMP_ICONS = ['star', 'heart', 'coffee', 'scissors', 'dumbbell', 'cutlery', 'bag', 'gift', 'check', 'crown'] as const;
export const PROGRESS_STYLES = ['stamps_grid', 'progress_bar', 'ring'] as const;
export const CARD_LAYOUTS = ['classic', 'banner', 'centered', 'split', 'compact'] as const;
export const CARD_TYPOGRAPHY = ['sans', 'serif', 'rounded', 'display'] as const;

/** The image slots a business may fill, and the asset kind each accepts (matches the API's SLOT_KIND). Asset ids only; never a link. */
export const ASSET_SLOTS = { logoAssetId: 'card_logo', backgroundAssetId: 'card_background', productAssetId: 'reward_image', earnedStampAssetId: 'card_stamp', unearnedStampAssetId: 'card_stamp' } as const;
export type AssetSlot = keyof typeof ASSET_SLOTS;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface CardDesignValues {
  programmeName: string;
  backgroundColor: string;
  textColor: string;
  accentColor: string;
  stampIcon: (typeof STAMP_ICONS)[number];
  progressStyle: (typeof PROGRESS_STYLES)[number];
  layout: (typeof CARD_LAYOUTS)[number];
  typography: (typeof CARD_TYPOGRAPHY)[number];
  showTier: boolean;
  showRewardAvailability: boolean;
  showQr: boolean;
  termsText: string;
  /** Ready image assets of this business chosen for each slot (ids only). The API re-checks ownership, kind and readiness at publish. */
  logoAssetId?: string | undefined;
  backgroundAssetId?: string | undefined;
  productAssetId?: string | undefined;
  /** Custom stamp art. Both or neither: the API rejects a design with only an earned image. Purely presentational. */
  earnedStampAssetId?: string | undefined;
  unearnedStampAssetId?: string | undefined;
}

export interface CardDesignDto {
  id: string;
  programId: string;
  version: number;
  status: 'draft' | 'published' | 'archived';
  design: Record<string, unknown>;
  createdAt: string;
}

export const DEFAULT_DESIGN: CardDesignValues = {
  programmeName: '',
  backgroundColor: '#ffffff',
  textColor: '#111111',
  accentColor: '#1d4ed8',
  stampIcon: 'star',
  progressStyle: 'stamps_grid',
  layout: 'classic',
  typography: 'sans',
  showTier: true,
  showRewardAvailability: true,
  showQr: true,
  termsText: '',
};

type FormLike = { get(name: string): FormDataEntryValue | null };

const str = (form: FormLike, name: string) => String(form.get(name) ?? '').trim();
const oneOf = <T extends string>(value: string, allowed: readonly T[], fallback: T): T => ((allowed as readonly string[]).includes(value) ? (value as T) : fallback);

/** Asset ids pass through only when UUID-shaped; the API checks they are this business's ready assets of the right kind. */
const assetIds = (get: (slot: AssetSlot) => string): Partial<Record<AssetSlot, string>> =>
  Object.fromEntries((Object.keys(ASSET_SLOTS) as AssetSlot[]).map((slot) => [slot, get(slot)] as const).filter(([, id]) => UUID.test(id)));

/** Builds the design object from the form. Unknown choices fall back to defaults here; the API still rejects anything invalid. */
export function buildDesignFromForm(form: FormLike): CardDesignValues {
  return {
    programmeName: str(form, 'programmeName'),
    backgroundColor: str(form, 'backgroundColor').toLowerCase(),
    textColor: str(form, 'textColor').toLowerCase(),
    accentColor: str(form, 'accentColor').toLowerCase(),
    stampIcon: oneOf(str(form, 'stampIcon'), STAMP_ICONS, DEFAULT_DESIGN.stampIcon),
    progressStyle: oneOf(str(form, 'progressStyle'), PROGRESS_STYLES, DEFAULT_DESIGN.progressStyle),
    layout: oneOf(str(form, 'layout'), CARD_LAYOUTS, DEFAULT_DESIGN.layout),
    typography: oneOf(str(form, 'typography'), CARD_TYPOGRAPHY, DEFAULT_DESIGN.typography),
    showTier: form.get('showTier') === 'on',
    showRewardAvailability: form.get('showRewardAvailability') === 'on',
    showQr: form.get('showQr') === 'on',
    termsText: String(form.get('termsText') ?? '').trim(),
    ...assetIds((slot) => str(form, slot)),
  };
}

/** Reads stored design JSON back into editable values, ignoring anything unexpected. */
export function valuesFromDesign(design: Record<string, unknown> | undefined): CardDesignValues {
  if (!design) return { ...DEFAULT_DESIGN };
  const s = (k: string, d: string) => (typeof design[k] === 'string' ? (design[k] as string) : d);
  const b = (k: string, d: boolean) => (typeof design[k] === 'boolean' ? (design[k] as boolean) : d);
  return {
    programmeName: s('programmeName', ''),
    backgroundColor: s('backgroundColor', DEFAULT_DESIGN.backgroundColor),
    textColor: s('textColor', DEFAULT_DESIGN.textColor),
    accentColor: s('accentColor', DEFAULT_DESIGN.accentColor),
    stampIcon: oneOf(s('stampIcon', ''), STAMP_ICONS, DEFAULT_DESIGN.stampIcon),
    progressStyle: oneOf(s('progressStyle', ''), PROGRESS_STYLES, DEFAULT_DESIGN.progressStyle),
    layout: oneOf(s('layout', ''), CARD_LAYOUTS, DEFAULT_DESIGN.layout),
    typography: oneOf(s('typography', ''), CARD_TYPOGRAPHY, DEFAULT_DESIGN.typography),
    showTier: b('showTier', true),
    showRewardAvailability: b('showRewardAvailability', true),
    showQr: b('showQr', true),
    termsText: s('termsText', ''),
    ...assetIds((slot) => s(slot, '')),
  };
}

/** The latest editable draft, else the published design, else nothing. */
export function currentDesign(designs: CardDesignDto[]): { draft?: CardDesignDto | undefined; published?: CardDesignDto | undefined } {
  const byVersion = [...designs].sort((a, b) => b.version - a.version);
  return { draft: byVersion.find((d) => d.status === 'draft'), published: byVersion.find((d) => d.status === 'published') };
}
