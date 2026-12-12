/** BP-02 public directory contract: `GET /public/businesses` (public fields only; no business ids, owners, contacts or private data). */
export type DirectoryBusiness = {
  handle: string;
  name: string;
  summary: string | null;
  category: { key: string; name: string } | null;
  city: string | null;
  countryCode: string | null;
  joinable: boolean;
  verified?: boolean;
};
export type DirectoryResult = {
  businesses: DirectoryBusiness[];
  categories: { key: string; name: string }[];
  places: { countryCode: string; cities: string[] }[];
};
export type DirectoryFilters = { q: string; category: string; country: string; city: string };

const KEY = /^[a-z0-9_]{2,80}$/;
const COUNTRY = /^[A-Za-z]{2}$/;

/** Reads the filters from the page's query string; anything malformed is dropped (never forwarded to the API). */
export function parseDirectoryFilters(raw: Record<string, string | string[] | undefined>): DirectoryFilters {
  const one = (k: string) => (typeof raw[k] === 'string' ? (raw[k] as string).trim() : '');
  const category = one('category').toLowerCase();
  const country = one('country');
  return {
    q: one('q').slice(0, 80),
    category: KEY.test(category) ? category : '',
    country: COUNTRY.test(country) ? country.toUpperCase() : '',
    city: one('city').slice(0, 80),
  };
}

export function directoryQuery(filters: DirectoryFilters, locale: string): string {
  const p = new URLSearchParams({ locale });
  if (filters.q) p.set('q', filters.q);
  if (filters.category) p.set('category', filters.category);
  if (filters.country) p.set('country', filters.country);
  if (filters.city) p.set('city', filters.city);
  return p.toString();
}

export const hasDirectoryFilters = (f: DirectoryFilters): boolean => Boolean(f.q || f.category || f.country || f.city);
