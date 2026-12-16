/**
 * BDPN-FIX-03C: turns the API's field-level validation errors for the public listing into the exact form field to mark, focus and explain.
 * The API reports `{ field, rule }` (never the rejected text). This module is pure so the mapping is tested without a browser.
 */
export interface ProfileFieldError { field: string; rule: string }

const FIELD = /^[a-z_]+(\[\d+\])?(\.[a-z_]+(\[\d+\])?)*$/;
const toSnake = (s: string) => s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

/** Reads the details of a PROFILE_VALIDATION_FAILED (`{details:[{field,rule}]}`) or a body-shape VALIDATION_ERROR (zod issues) into safe field errors. */
export function readProfileFieldErrors(details: unknown): ProfileFieldError[] {
  const list = Array.isArray(details) ? details : typeof details === 'object' && details !== null && Array.isArray((details as { details?: unknown }).details) ? (details as { details: unknown[] }).details : [];
  const out: ProfileFieldError[] = [];
  for (const item of list.slice(0, 50)) {
    if (typeof item !== 'object' || item === null) continue;
    const entry = item as { field?: unknown; rule?: unknown; path?: unknown };
    if (typeof entry.field === 'string' && typeof entry.rule === 'string' && entry.field.length <= 80 && FIELD.test(entry.field) && /^[a-z_]{1,32}$/.test(entry.rule)) out.push({ field: entry.field, rule: entry.rule });
    else if (Array.isArray(entry.path)) {
      const field = entry.path.reduce<string>((acc, seg) => (typeof seg === 'number' ? `${acc}[${seg}]` : `${acc ? acc + '.' : ''}${toSnake(String(seg))}`), '');
      if (field && field.length <= 80 && FIELD.test(field)) out.push({ field, rule: 'invalid' });
    }
  }
  return out;
}

export type ProfileMessageKey = 'required' | 'length' | 'characters' | 'contactPattern' | 'invalid' | 'invalidUrl' | 'invalidCountry' | 'invalidTime' | 'wrongHost' | 'duplicate' | 'overlap' | 'tooMany' | 'notAllowed';
const RULE_MESSAGE: Readonly<Record<string, ProfileMessageKey>> = {
  required: 'required', length: 'length', characters: 'characters', contact_pattern: 'contactPattern', invalid: 'invalid', unsupported_locale: 'invalid',
  invalid_url: 'invalidUrl', invalid_host: 'invalidUrl', invalid_country: 'invalidCountry', invalid_time: 'invalidTime', wrong_host: 'wrongHost',
  duplicate: 'duplicate', overlap: 'overlap', too_many: 'tooMany', too_many_lines: 'tooMany', not_allowed: 'notAllowed', opt_in_required: 'notAllowed',
};
export const messageKeyFor = (rule: string): ProfileMessageKey => RULE_MESSAGE[rule] ?? 'invalid';

/** What the submitted payload looked like, so API positions can be mapped back to the screen. */
export interface ProfileFormMap {
  /** Locales of the submitted translations, in payload order. */
  translationLocales: readonly string[];
  /** The default (required) locale. */
  primary: string;
  /** For each submitted location, its index in the on-screen list. */
  locationScreenIndexes: readonly number[];
  /** Days of the submitted opening hours, in payload order. */
  hourDays: readonly string[];
  /** Platforms of the submitted social links, in payload order. */
  socialPlatforms: readonly string[];
}
export interface ResolvedFieldError { id: string; messageKey: ProfileMessageKey; field: string }

/** The DOM id of the control an API field refers to, or null when it has no single control (it is then shown in the summary only). */
export function elementIdFor(field: string, map: ProfileFormMap): string | null {
  let m: RegExpExecArray | null;
  if (field === 'website_url') return 'pp-website';
  if (field === 'translations.default_locale') return `pp-name-${map.primary}`;
  if ((m = /^translations\[(\d+)\]\.(display_name|summary|description|locale)$/.exec(field))) {
    const locale = map.translationLocales[Number(m[1])] ?? map.primary;
    return `pp-${m[2] === 'display_name' || m[2] === 'locale' ? 'name' : m[2] === 'summary' ? 'summary' : 'desc'}-${locale}`;
  }
  if (field === 'translations') return `pp-name-${map.primary}`;
  if (field === 'locations') return 'pp-loc-label-0';
  if ((m = /^locations\[(\d+)\]\.(label|city|country_code|region|street_address|kind)$/.exec(field))) {
    const screen = map.locationScreenIndexes[Number(m[1])] ?? Number(m[1]);
    const part = m[2] === 'country_code' ? 'country' : m[2] === 'city' ? 'city' : 'label';
    return `pp-loc-${part}-${screen}`;
  }
  if ((m = /^presentation\.hours\[(\d+)\]/.exec(field)) || (m = /^hours\[(\d+)\]/.exec(field))) {
    const day = map.hourDays[Number(m[1])];
    return day ? `pp-hours-${day}-open` : null;
  }
  if ((m = /^(?:presentation\.)?social\[(\d+)\]/.exec(field))) {
    const platform = map.socialPlatforms[Number(m[1])];
    return platform ? `pp-social-${platform}` : null;
  }
  if (/^(?:presentation\.)?contact\.email$/.test(field)) return 'pp-email';
  if (/^(?:presentation\.)?contact\.phone$/.test(field)) return 'pp-phone';
  return null;
}

export function resolveProfileFieldErrors(errors: readonly ProfileFieldError[], map: ProfileFormMap): { byId: Record<string, ResolvedFieldError>; ordered: ResolvedFieldError[]; unplaced: ProfileFieldError[] } {
  const byId: Record<string, ResolvedFieldError> = {}; const ordered: ResolvedFieldError[] = []; const unplaced: ProfileFieldError[] = [];
  for (const e of errors) {
    const id = elementIdFor(e.field, map);
    if (!id) { unplaced.push(e); continue; }
    if (byId[id]) continue; // the first problem on a field is the one explained
    const resolved = { id, messageKey: messageKeyFor(e.rule), field: e.field };
    byId[id] = resolved; ordered.push(resolved);
  }
  return { byId, ordered, unplaced };
}
