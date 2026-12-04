/** A11: shapes of the business side of the EXISTING BDPN publication workflow (GET /business-profile). Safe to import from client components. */
export const PROFILE_LOCALES = ['en', 'es', 'fr', 'ar'] as const;
export type ProfileLocale = (typeof PROFILE_LOCALES)[number];

export interface PublicProfileTranslation {
  locale: string;
  displayName: string;
  summary?: string | null;
  description?: string | null;
}

export interface PublicProfileLocation {
  kind: string;
  label: string;
  countryCode?: string | null;
  city?: string | null;
  region?: string | null;
  streetAddress?: string | null;
}

/** Optional presentation fields (hours, social links, published contact, show-my-programme). Images are registry references and need media storage. */
export interface PublicProfilePresentation {
  logoAssetId?: string | null;
  coverAssetId?: string | null;
  hours?: { day: string; closed?: boolean; intervals?: { open: string; close: string }[] }[] | null;
  social?: { platform: string; url: string }[] | null;
  contact?: { email?: string | null; phone?: string | null } | null;
  publishProgramme?: boolean;
}
export const SOCIAL_PLATFORMS = ['instagram', 'facebook', 'x', 'tiktok', 'youtube', 'linkedin'] as const;
export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;

export interface PublicProfileContent {
  presentation?: PublicProfilePresentation | null;
  websiteUrl?: string | null;
  translations: PublicProfileTranslation[];
  locations: PublicProfileLocation[];
  streetAddressOptIn?: boolean;
}

export type PublicationState = 'unpublished' | 'published' | 'suspended' | 'withdrawn';

export interface PublicProfileState {
  publicationState: PublicationState;
  version: number;
  profileHandle: string | null;
  suspended: boolean;
  open: { revisionId: string; revisionNo: number; status: 'draft' | 'submitted'; input: PublicProfileContent } | null;
  lastRejection: { revisionId: string; reasonCode: string | null } | null;
}
