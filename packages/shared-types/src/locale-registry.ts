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
  hi: unreviewed('sha256:6fc7d3ef2167fa304fe14006b911cd35506e773d7307398919d5c3a0d8f3f96e'),
  ur: unreviewed('sha256:03f05ce4cee05752f5bef267878747aee54828501d26935878ca80df75b75ce6'),
  fil: unreviewed('sha256:45bcea4a5550532b3f26b6f0b87ff021ad08a261b7c36f46d5b2998d1e2ba4e2'),
  bn: unreviewed('sha256:c19f9e3f60cf4d13e553f2e0ca18890f0a41850e6b410327a4b38ebb0b74a0d7'),
  sw: unreviewed('sha256:6cad37b2d0dce5b8e5b298bd4337975de37ec428ceafb75a57e543054c83ae82'),
  lg: unreviewed('sha256:84999db16b290509ce061dd04aaead4cd9b7eb43c3d27538a3e50ce1d2d99170'),
  tr: unreviewed('sha256:5abc28c94d89acbec44d78d07af8d3e2b972aa850b15fbafbd52642ca536c7bb'),
  de: unreviewed('sha256:641c4f72ffc0438cb9db6e319c0c8d12d8a5d28f6aa90129e5f8c4c7aa40073c'),
  pt: unreviewed('sha256:e9f3c91470e31802d85c815ca74590a51de494751871bf6cb85b38b6159c3bce'),
  ru: unreviewed('sha256:2c0a5a89cbc3a0cfb2d1a4e3d6c32b77a3ddbe204c220697bfa5905cddfc6f40'),
  id: unreviewed('sha256:6b19f58c952636e69f1c46e5b3b672ceec27540acb1b63c8d608b142748c8000'),
  'zh-Hans': unreviewed('sha256:d196f242a9ee2466eb950776670f2a23579f73ca99462ced3d8b09dc7b805d7c'),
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
