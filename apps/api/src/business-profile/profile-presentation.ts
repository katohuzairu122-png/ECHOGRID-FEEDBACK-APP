import { normalizeProfileWebsite } from './profile-content';

/**
 * A11 presentation fields of a profile revision: logo and cover image references, weekly operating hours, social links and explicitly published
 * contact details. Every field is OPTIONAL and business-controlled; nothing is public unless it is part of an approved revision (the same
 * digest-bound review as the rest of the profile). Pure functions, Workers-safe, no database. Images are references to business-owned registry
 * assets (`business_assets`), never URLs or bytes. No private customer, staff or financial data can enter: the shapes below are closed.
 */
export const PROFILE_WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type ProfileWeekday = (typeof PROFILE_WEEKDAYS)[number];

/** Each platform is bound to its own hosts, so a social link cannot point somewhere else under a platform's name. */
export const PROFILE_SOCIAL_PLATFORMS = {
  instagram: ['instagram.com'],
  facebook: ['facebook.com', 'fb.com'],
  x: ['x.com', 'twitter.com'],
  tiktok: ['tiktok.com'],
  youtube: ['youtube.com', 'youtu.be'],
  linkedin: ['linkedin.com'],
} as const;
export type ProfileSocialPlatform = keyof typeof PROFILE_SOCIAL_PLATFORMS;

export const PRESENTATION_LIMITS = { social: 6, intervalsPerDay: 2 } as const;

export type HoursInput = { day: string; closed?: boolean | undefined; intervals?: { open: string; close: string }[] | undefined };
export type PresentationInput = {
  logoAssetId?: string | null | undefined;
  coverAssetId?: string | null | undefined;
  hours?: HoursInput[] | null | undefined;
  social?: { platform: string; url: string }[] | null | undefined;
  contact?: { email?: string | null | undefined; phone?: string | null | undefined } | null | undefined;
  /** The business chooses to show its ACTIVE loyalty programme (terms and card look only, never customer data) on the public profile. */
  publishProgramme?: boolean | undefined;
};

export type NormalizedHours = { day: ProfileWeekday; closed: boolean; intervals: { open: string; close: string }[] };
export type NormalizedPresentation = {
  logoAssetId: string | null;
  coverAssetId: string | null;
  hours: NormalizedHours[];
  social: { platform: ProfileSocialPlatform; url: string }[];
  contact: { email: string | null; phone: string | null };
  publishProgramme: boolean;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const EMAIL = /^[^\s@<>"]{1,64}@[^\s@<>"]{1,190}\.[^\s@<>"]{2,24}$/;
const PHONE = /^\+[1-9]\d{6,14}$/;
const DAYS: readonly string[] = PROFILE_WEEKDAYS;

type FieldError = { field: string; rule: string };

export const emptyPresentation = (): NormalizedPresentation => ({ logoAssetId: null, coverAssetId: null, hours: [], social: [], contact: { email: null, phone: null }, publishProgramme: false });

export function isEmptyPresentation(p: NormalizedPresentation | null | undefined): boolean {
  return !p || (p.logoAssetId === null && p.coverAssetId === null && p.hours.length === 0 && p.social.length === 0 && p.contact.email === null && p.contact.phone === null && !p.publishProgramme);
}

/** Never throws: returns every field error and no echo of the rejected value. `null` input means "no presentation fields". */
export function validateProfilePresentation(input: PresentationInput | null | undefined): { ok: true; value: NormalizedPresentation } | { ok: false; errors: FieldError[] } {
  const errors: FieldError[] = [];
  const fail = (field: string, rule: string) => errors.push({ field, rule });
  const value = emptyPresentation();
  if (input === null || input === undefined) return { ok: true, value };
  if (typeof input !== 'object') return { ok: false, errors: [{ field: 'presentation', rule: 'invalid' }] };

  if (input.publishProgramme !== undefined && typeof input.publishProgramme !== 'boolean') fail('publish_programme', 'invalid');
  else value.publishProgramme = input.publishProgramme === true;

  for (const key of ['logoAssetId', 'coverAssetId'] as const) {
    const raw = input[key];
    if (raw === undefined || raw === null || raw === '') continue;
    if (typeof raw === 'string' && UUID.test(raw)) value[key] = raw.toLowerCase();
    else fail(key === 'logoAssetId' ? 'logo_asset_id' : 'cover_asset_id', 'invalid');
  }

  if (input.hours !== undefined && input.hours !== null) {
    if (!Array.isArray(input.hours) || input.hours.length > 7) fail('hours', 'invalid');
    else {
      const seen = new Set<string>();
      input.hours.forEach((entry, i) => {
        const base = `hours[${i}]`;
        if (typeof entry !== 'object' || entry === null || !DAYS.includes(entry.day)) return fail(`${base}.day`, 'invalid');
        if (seen.has(entry.day)) return fail(`${base}.day`, 'duplicate');
        seen.add(entry.day);
        const closed = entry.closed === true;
        const intervals: { open: string; close: string }[] = [];
        const raw = entry.intervals ?? [];
        if (!Array.isArray(raw) || raw.length > PRESENTATION_LIMITS.intervalsPerDay || (closed && raw.length > 0) || (!closed && raw.length === 0)) {
          return fail(`${base}.intervals`, 'invalid');
        }
        for (const [j, interval] of raw.entries()) {
          const ok = interval && typeof interval.open === 'string' && typeof interval.close === 'string' && TIME.test(interval.open) && TIME.test(interval.close);
          // Midnight (00:00) is the end of the opening day when the opening time is later than midnight. Other overnight intervals must be split.
          if (!ok || (interval.open >= interval.close && !(interval.close === '00:00' && interval.open !== '00:00'))) return fail(`${base}.intervals[${j}]`, 'invalid_time');
          intervals.push({ open: interval.open, close: interval.close });
        }
        intervals.sort((a, b) => (a.open < b.open ? -1 : 1));
        if (intervals.length === 2 && (intervals[0]!.close === '00:00' || intervals[0]!.close > intervals[1]!.open)) return fail(`${base}.intervals`, 'overlap');
        value.hours.push({ day: entry.day as ProfileWeekday, closed, intervals });
      });
      value.hours.sort((a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day));
    }
  }

  if (input.social !== undefined && input.social !== null) {
    if (!Array.isArray(input.social) || input.social.length > PRESENTATION_LIMITS.social) fail('social', 'invalid');
    else {
      const seen = new Set<string>();
      input.social.forEach((entry, i) => {
        const base = `social[${i}]`;
        if (typeof entry !== 'object' || entry === null || !(entry.platform in PROFILE_SOCIAL_PLATFORMS)) return fail(`${base}.platform`, 'invalid');
        if (seen.has(entry.platform)) return fail(`${base}.platform`, 'duplicate');
        seen.add(entry.platform);
        const normalized = normalizeProfileWebsite(entry.url);
        if ('rule' in normalized) return fail(`${base}.url`, normalized.rule);
        const host = new URL(normalized.value).hostname.replace(/^www\./, '');
        const allowed: readonly string[] = PROFILE_SOCIAL_PLATFORMS[entry.platform as ProfileSocialPlatform];
        if (!allowed.some((h) => host === h || host.endsWith(`.${h}`))) return fail(`${base}.url`, 'wrong_host');
        value.social.push({ platform: entry.platform as ProfileSocialPlatform, url: normalized.value });
      });
    }
  }

  if (input.contact !== undefined && input.contact !== null) {
    if (typeof input.contact !== 'object') fail('contact', 'invalid');
    else {
      const email = typeof input.contact.email === 'string' ? input.contact.email.trim() : '';
      const phone = typeof input.contact.phone === 'string' ? input.contact.phone.replace(/[\s().-]/g, '') : '';
      if (input.contact.email !== undefined && input.contact.email !== null && input.contact.email !== '' && !EMAIL.test(email)) fail('contact.email', 'invalid');
      else if (email) value.contact.email = email.toLowerCase();
      if (input.contact.phone !== undefined && input.contact.phone !== null && input.contact.phone !== '' && !PHONE.test(phone)) fail('contact.phone', 'invalid');
      else if (phone) value.contact.phone = phone;
    }
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, value };
}

/** Canonical (digest) form, with snake_case keys like the rest of the frozen profile digest. Only used when the presentation is not empty. */
export function canonicalPresentation(p: NormalizedPresentation) {
  return {
    logo_asset_id: p.logoAssetId,
    cover_asset_id: p.coverAssetId,
    hours: p.hours.map((h) => ({ day: h.day, closed: h.closed, intervals: h.intervals.map((i) => ({ open: i.open, close: i.close })) })),
    social: [...p.social].sort((a, b) => (a.platform < b.platform ? -1 : 1)).map((s) => ({ platform: s.platform, url: s.url })),
    contact: { email: p.contact.email, phone: p.contact.phone },
    publish_programme: p.publishProgramme,
  };
}
