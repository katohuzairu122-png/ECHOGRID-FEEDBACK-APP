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
  hi: unreviewed('sha256:826a08c453968e85752664b17e69d2a6161ef30d3381b2d1ad5c65e5f3e1bc79'),
  ur: unreviewed('sha256:e7a15950a68938329af9d3703449885c3c0c675603d70ad2631060c96ec8b38f'),
  fil: unreviewed('sha256:4da4683a4c2862aea71989f19d2b1b9f7a07043f4fd77e124f3a4f09eabfdd9c'),
  bn: unreviewed('sha256:a97c20cdbfdc6bba5a2566227e182ed98a894a85e4a42515e03c4c6c237b543a'),
  sw: unreviewed('sha256:e137207f5ee6eac3f32bfa68dbb25538bdd458c77783f56f1b5da7db87eb83e7'),
  lg: unreviewed('sha256:1e363648487bf8bfa9109356f40f58c71f844ec40efcb386e4808780aec863b8'),
  tr: unreviewed('sha256:ed1c0a1d6981e61de516c0f8a4377dfc7c547aeb8589b95b1fb3cdea04baf1a3'),
  de: unreviewed('sha256:3ef0e3d464ccb461580b328032731f2ddb7f8e1c048ff346647c1170db126939'),
  pt: unreviewed('sha256:a51649146346800bb7067a84cefdf42429a9f8b869055fe5354cb92cce755ed9'),
  ru: unreviewed('sha256:496d6a0ecab9a6f94ba5c7419dfd758d7eb61455be4a918ae14c2e2a08aabcc8'),
  id: unreviewed('sha256:a80b0a01da2bbab045e1075995c9fa7e1e3e7b48b9a4b4e5fb2279c337f31efa'),
  'zh-Hans': unreviewed('sha256:725a0b7ed7e71ac69b3721b252670be29bf0ceaafd32a220ed6ee31d7738ace2'),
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
