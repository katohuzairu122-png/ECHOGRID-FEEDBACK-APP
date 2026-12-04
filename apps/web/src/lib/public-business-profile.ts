import type { ProgrammeCardView } from '@echo-grid-feedback/shared-types';

export type PublicCardLook = { backgroundColor: string; textColor: string; accentColor: string; stampIcon: string; progressStyle: string; termsText: string; programmeName: string };
export type PublicProgramme = { type: string; view: ProgrammeCardView; rewardNames: Record<string, string>; look: PublicCardLook | null };

/** Public business profile as returned by `GET /public/businesses/:handle` (A11). Public fields only; no business id, owner or private data. */
export type PublicBusinessProfile = {
  handle: string;
  name: string;
  summary: string | null;
  description: string | null;
  category: { key: string; name: string } | null;
  websiteUrl: string | null;
  city: string | null;
  countryCode: string | null;
  joinable: boolean;
  logoAssetId?: string | null;
  coverAssetId?: string | null;
  hours?: { day: string; closed: boolean; intervals: { open: string; close: string }[] }[];
  social?: { platform: string; url: string }[];
  contact?: { email: string | null; phone: string | null };
  programme?: PublicProgramme | null;
  /** OD-33: present only while the platform currently lists the business as verified (the same source as B2B eligibility). Never inferred or self-declared. */
  verification?: { status: 'verified'; verifiedAt: string } | null;
  locations: { kind: string; label: string; countryCode: string | null; city: string | null; region: string | null; streetAddress: string | null }[];
};

/** The opaque public handle: 22 base64url characters (mirrors the API's PROFILE_HANDLE_PATTERN). Anything else is a 404 without an API call. */
export const PUBLIC_PROFILE_HANDLE_PATTERN = /^[A-Za-z0-9_-]{22}$/;
