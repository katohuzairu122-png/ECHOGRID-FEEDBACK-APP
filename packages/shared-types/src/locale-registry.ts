/** Registration is metadata only. Availability is an explicit, separate release gate. */
interface LocaleDefinition {
  englishName: string;
  nativeName: string;
  direction: 'ltr' | 'rtl';
  formattingLocale: string;
  fallbackLocale: 'en';
  script: string;
  fontRequirement: string;
  readiness: 'existing' | 'registered' | 'translation-in-development' | 'technically-validated' | 'linguistic-review-pending' | 'approved' | 'owner-activated-unreviewed';
  available: boolean;
}

/** Owner-approved Batch 2 priority order. Drafting does not change availability. */
export const BATCH_2_DRAFT_LOCALES = [
  'hi', 'ur', 'fil', 'bn', 'sw', 'lg', 'tr', 'de', 'pt', 'ru', 'id', 'zh-Hans',
] as const;
export const EXISTING_UI_LOCALES = ['en', 'es', 'fr', 'ar'] as const;
export const INTENDED_UI_LOCALES = [...EXISTING_UI_LOCALES, ...BATCH_2_DRAFT_LOCALES] as const;
export type InterfaceLocale = (typeof INTENDED_UI_LOCALES)[number];
export type PriorityLocale = (typeof BATCH_2_DRAFT_LOCALES)[number];

/** A qualified human review of the exact revision. */
interface ReviewedLinguisticEvidence { revision: string; reviewer: string; evidence: string }
/**
 * The Owner's explicit decision to publish an exact revision without qualified
 * linguistic review. It is recorded as such and never presented as a review.
 */
export const OWNER_UNREVIEWED_WAIVER = 'owner-activated-unreviewed-ai-draft' as const;
interface WaivedLinguisticEvidence { revision: string; waiver: typeof OWNER_UNREVIEWED_WAIVER; evidence: string }

interface LocaleApprovalEvidence {
  /** Immutable revision of the two catalogue shards plus governing fallback inventory. */
  revision: string;
  technical: { revision: string; evidence: string };
  linguistic: ReviewedLinguisticEvidence | WaivedLinguisticEvidence;
  owner: { revision: string; authorization: string; active: boolean };
}

const OWNER_DECISION_15_DEC_2026 =
  'Owner decision, 15 Dec 2026 (I18N-REL owner activation): publish this exact revision live now as an unreviewed AI draft, '
  + 'overriding the 04C qualified-review gate. Legal, consent and Community content stay on their governing locales.';
const unreviewed = (revision: string): LocaleApprovalEvidence => ({
  revision,
  technical: { revision, evidence: 'Revision-bound 04C packet generated from main a4def7518686b28dfdbc8661e2ba58aa79ea591d; exact-head CI on the activation PR' },
  linguistic: { revision, waiver: OWNER_UNREVIEWED_WAIVER, evidence: 'Unreviewed AI draft. No qualified linguistic review exists for this revision.' },
  owner: { revision, authorization: OWNER_DECISION_15_DEC_2026, active: true },
});

/**
 * Release records. Each 15 Dec 2026 entry is an unreviewed AI draft activated by
 * explicit Owner decision; a later qualified review replaces its linguistic
 * record. Any change to a shard or the English catalogue changes the revision
 * and fails CI until the record is renewed.
 */
const RELEASE_APPROVALS: Readonly<Partial<Record<PriorityLocale, LocaleApprovalEvidence>>> = Object.freeze({
  hi: unreviewed('sha256:aefefddb25db49cf13504e0ca3b0028472d424584d71ca5d42764897112d8792'),
  ur: unreviewed('sha256:f44ed465772b8d7fc5c8aaf49f231b067335dfd74ebef8bd90df97934c46c136'),
  fil: unreviewed('sha256:315440acb03d8254eeaa170a75d66eb9ff5ae0ac0df2ff784102c445586fae49'),
  bn: unreviewed('sha256:2abe33fa9f2a7354c20b541e8f1d54fc58235190162c8a7eb11ef3affad2ff0f'),
  sw: unreviewed('sha256:b7aacf35a646ecfe481bfa9e7645106dc897096badf2b8c6544a0db9e624defd'),
  lg: unreviewed('sha256:4efb01ddf2e801d25b3c082dcf33528194d23b781a98333ae1d03629a38c2119'),
  tr: unreviewed('sha256:26aa5ef81d8a41b10304722cc742893e1107fd3d64d03260f128b9939027a4e8'),
  de: unreviewed('sha256:c07a497043b978e5817ec26f831a2dccda4365e8cb48d75df750f74eed1952ad'),
  pt: unreviewed('sha256:22a6b99d9b3607ae6306d30f20f17c5167b0087b9e4755dfee31190075b69ccf'),
  ru: unreviewed('sha256:72ace0216d53da0db836bf94399cfd135da1d1e930cdfea01e1131436ec7abdb'),
  id: unreviewed('sha256:dfc7a8c81e266f7b759aa44dadc52150504dd59a431087ef54516e72d5536781'),
  'zh-Hans': unreviewed('sha256:32540e3c93586b308d369eaded697704482c0bc8ec2752feeb9242f0cc8f28ff'),
});
const present = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;

function hasLinguisticBasis(linguistic: Partial<ReviewedLinguisticEvidence & WaivedLinguisticEvidence> | undefined, revision: string): boolean {
  if (!linguistic || linguistic.revision !== revision || !present(linguistic.evidence)) return false;
  if ('waiver' in linguistic) return linguistic.waiver === OWNER_UNREVIEWED_WAIVER && !('reviewer' in linguistic);
  return present(linguistic.reviewer);
}

export function isLocaleReleaseApproved(record: Partial<LocaleApprovalEvidence> | null | undefined): boolean {
  if (!record || !present(record.revision) || !/^sha256:[a-f0-9]{64}$/.test(record.revision)) return false;
  const { revision, technical, linguistic, owner } = record;
  return technical?.revision === revision && present(technical.evidence)
    && hasLinguisticBasis(linguistic, revision)
    && owner?.revision === revision && present(owner.authorization) && owner.active === true;
}

/** True only for a qualified human review; an Owner waiver is never a review. */
export function isLocaleLinguisticallyReviewed(record: Partial<LocaleApprovalEvidence> | null | undefined): boolean {
  return isLocaleReleaseApproved(record) && !!record?.linguistic && !('waiver' in record.linguistic);
}

/** Whether an available priority locale was published by Owner waiver without qualified review. */
export function isOwnerActivatedUnreviewed(locale: PriorityLocale): boolean {
  const record = RELEASE_APPROVALS[locale];
  return isLocaleReleaseApproved(record) && !isLocaleLinguisticallyReviewed(record);
}

/** What the recorded release evidence of a priority locale rests on. A waiver is never a review. */
export function getLocaleLinguisticBasis(locale: PriorityLocale): 'qualified-review' | 'owner-waiver' | 'none' {
  const record = RELEASE_APPROVALS[locale];
  if (!isLocaleReleaseApproved(record)) return 'none';
  return isLocaleLinguisticallyReviewed(record) ? 'qualified-review' : 'owner-waiver';
}

/** Used by the release CI to detect edits after the recorded catalogue review. */
export function getReviewedLocaleRevision(locale: PriorityLocale): string | null {
  return RELEASE_APPROVALS[locale]?.revision ?? null;
}

/** Legal documents and Community content never derive eligibility from this approval record. */
export function resolveExistingContentLocale(code: string | null | undefined): (typeof EXISTING_UI_LOCALES)[number] {
  return EXISTING_UI_LOCALES.find((entry) => entry === code) ?? 'en';
}

const batch2DraftLocales: ReadonlySet<string> = new Set(BATCH_2_DRAFT_LOCALES);

function language(
  tag: string, englishName: string, nativeName: string, script: string, fontRequirement: string, alreadyAvailable: boolean,
  direction: LocaleDefinition['direction'] = 'ltr',
): LocaleDefinition {
  const priority = batch2DraftLocales.has(tag);
  const record = priority ? RELEASE_APPROVALS[tag as PriorityLocale] : undefined;
  const available = alreadyAvailable || (priority && isLocaleReleaseApproved(record));
  const released = isLocaleLinguisticallyReviewed(record) ? 'approved' : 'owner-activated-unreviewed';
  return {
    englishName, nativeName, script, fontRequirement, available, direction,
    formattingLocale: tag, fallbackLocale: 'en', readiness: alreadyAvailable ? 'existing' : available ? released : priority ? 'translation-in-development' : 'registered',
  };
}

/** Keyed by canonical BCP 47 tag. Order of the existing choices is preserved. */
export const LOCALE_REGISTRY = {
  en: language('en', 'English', 'English', 'Latn', 'Latin', true),
  es: language('es', 'Spanish', 'Español', 'Latn', 'Latin and extended Latin', true),
  fr: language('fr', 'French', 'Français', 'Latn', 'Latin and extended Latin', true),
  ar: language('ar', 'Arabic', 'العربية', 'Arab', 'Arabic shaping', true, 'rtl'),
  de: language('de', 'German', 'Deutsch', 'Latn', 'Latin and extended Latin', false),
  it: language('it', 'Italian', 'Italiano', 'Latn', 'Latin and extended Latin', false),
  pt: language('pt', 'Portuguese', 'Português', 'Latn', 'Latin and extended Latin', false),
  nl: language('nl', 'Dutch', 'Nederlands', 'Latn', 'Latin and extended Latin', false),
  pl: language('pl', 'Polish', 'Polski', 'Latn', 'Latin and extended Latin', false),
  ro: language('ro', 'Romanian', 'Română', 'Latn', 'Latin and extended Latin', false),
  ru: language('ru', 'Russian', 'Русский', 'Cyrl', 'Cyrillic', false),
  uk: language('uk', 'Ukrainian', 'Українська', 'Cyrl', 'Ukrainian Cyrillic', false),
  el: language('el', 'Greek', 'Ελληνικά', 'Grek', 'Greek', false),
  sv: language('sv', 'Swedish', 'Svenska', 'Latn', 'Latin and extended Latin', false),
  nb: language('nb', 'Norwegian Bokmål', 'Norsk bokmål', 'Latn', 'Latin and extended Latin', false),
  da: language('da', 'Danish', 'Dansk', 'Latn', 'Latin and extended Latin', false),
  fi: language('fi', 'Finnish', 'Suomi', 'Latn', 'Latin and extended Latin', false),
  cs: language('cs', 'Czech', 'Čeština', 'Latn', 'Latin and extended Latin', false),
  hu: language('hu', 'Hungarian', 'Magyar', 'Latn', 'Latin and extended Latin', false),
  hi: language('hi', 'Hindi', 'हिन्दी', 'Deva', 'Devanagari shaping', false),
  ur: language('ur', 'Urdu', 'اردو', 'Arab', 'Urdu glyphs and Arabic shaping', false, 'rtl'),
  bn: language('bn', 'Bengali', 'বাংলা', 'Beng', 'Bengali shaping', false),
  ta: language('ta', 'Tamil', 'தமிழ்', 'Taml', 'Tamil shaping', false),
  ne: language('ne', 'Nepali', 'नेपाली', 'Deva', 'Devanagari shaping', false),
  si: language('si', 'Sinhala', 'සිංහල', 'Sinh', 'Sinhala shaping', false),
  'zh-Hans': language('zh-Hans', 'Simplified Chinese', '简体中文', 'Hans', 'Simplified Chinese CJK', false),
  'zh-Hant': language('zh-Hant', 'Traditional Chinese', '繁體中文', 'Hant', 'Traditional Chinese CJK', false),
  ja: language('ja', 'Japanese', '日本語', 'Jpan', 'Japanese CJK and kana', false),
  ko: language('ko', 'Korean', '한국어', 'Kore', 'Hangul', false),
  id: language('id', 'Indonesian', 'Bahasa Indonesia', 'Latn', 'Latin', false),
  ms: language('ms', 'Malay', 'Bahasa Melayu', 'Latn', 'Latin', false),
  th: language('th', 'Thai', 'ไทย', 'Thai', 'Thai shaping', false),
  vi: language('vi', 'Vietnamese', 'Tiếng Việt', 'Latn', 'Vietnamese extended Latin', false),
  fil: language('fil', 'Filipino', 'Filipino', 'Latn', 'Latin and extended Latin', false),
  sw: language('sw', 'Swahili', 'Kiswahili', 'Latn', 'Latin', false),
  lg: language('lg', 'Luganda', 'Luganda', 'Latn', 'Latin and extended Latin', false),
  ha: language('ha', 'Hausa', 'Hausa', 'Latn', 'Hausa extended Latin', false),
  yo: language('yo', 'Yoruba', 'Yorùbá', 'Latn', 'Yoruba extended Latin', false),
  am: language('am', 'Amharic', 'አማርኛ', 'Ethi', 'Ethiopic', false),
  tr: language('tr', 'Turkish', 'Türkçe', 'Latn', 'Turkish extended Latin', false),
} as const satisfies Readonly<Record<string, LocaleDefinition>>;

export type RegisteredLocale = keyof typeof LOCALE_REGISTRY;
export const REGISTERED_LOCALES: readonly RegisteredLocale[] = Object.keys(LOCALE_REGISTRY) as RegisteredLocale[];
export const SUPPORTED_LOCALES: readonly InterfaceLocale[] = INTENDED_UI_LOCALES.filter(
  (code) => LOCALE_REGISTRY[code].available,
);
export const hasReleasedPriorityLocales = (): boolean => SUPPORTED_LOCALES.length > EXISTING_UI_LOCALES.length;
export const RTL_LOCALES: readonly RegisteredLocale[] = REGISTERED_LOCALES.filter(
  (code) => LOCALE_REGISTRY[code].direction === 'rtl',
);

export function isRegisteredLocale(value: string | null | undefined): value is RegisteredLocale {
  return typeof value === 'string' && Object.hasOwn(LOCALE_REGISTRY, value);
}

/** Search only currently selectable choices; labels may be typed with or without accents. */
export function searchSupportedLocales(query: string): readonly InterfaceLocale[] {
  const normalize = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
  const term = normalize(query);
  if (!term) return SUPPORTED_LOCALES;
  return SUPPORTED_LOCALES.filter((code) => {
    const { englishName, nativeName } = LOCALE_REGISTRY[code];
    return [code.toLowerCase(), normalize(englishName), normalize(nativeName)].some((value) => value.includes(term));
  });
}
