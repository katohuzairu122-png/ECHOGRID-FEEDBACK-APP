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
  locations: { kind: string; label: string; countryCode: string | null; city: string | null; region: string | null; streetAddress: string | null }[];
};

/** The opaque public handle: 22 base64url characters (mirrors the API's PROFILE_HANDLE_PATTERN). Anything else is a 404 without an API call. */
export const PUBLIC_PROFILE_HANDLE_PATTERN = /^[A-Za-z0-9_-]{22}$/;
