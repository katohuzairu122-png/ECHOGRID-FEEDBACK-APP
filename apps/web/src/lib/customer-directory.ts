/** CONT-03: DTOs and paging helpers for the business customer directory (API: GET /crm/customers). */
export const DIRECTORY_STATUSES = ['active', 'pending', 'suspended', 'left', 'business_exited', 'closed'] as const;
export type DirectoryStatus = (typeof DIRECTORY_STATUSES)[number];
export const DIRECTORY_PAGE_SIZE = 25;

export interface DirectoryEntryDto {
  membershipId: string;
  customerId: string;
  name: string | null;
  avatarKey: string | null;
  status: DirectoryStatus;
  joinedAt: string;
  loyalty: { accountId: string; points: number; tierId: string | null; lastVisitAt: string | null } | null;
  purchases: { count: number; total: string; firstAt: string | null; lastAt: string | null };
}

export interface DirectoryParams { status: DirectoryStatus; search: string; page: number }

/** Reads the URL query defensively: unknown status falls back to active, search is trimmed and capped, page is a positive integer. */
export function parseDirectoryParams(raw: { status?: string | string[]; q?: string | string[]; page?: string | string[] }): DirectoryParams {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
  const status = (DIRECTORY_STATUSES as readonly string[]).includes(one(raw.status)) ? (one(raw.status) as DirectoryStatus) : 'active';
  const search = one(raw.q).trim().slice(0, 60);
  const n = Number(one(raw.page));
  const page = Number.isInteger(n) && n >= 1 && n <= 4000 ? n : 1;
  return { status, search, page };
}

/** API query string for one page. Asks for one extra row to know whether a next page exists. */
export function directoryQuery(p: DirectoryParams): string {
  const q = new URLSearchParams({ status: p.status, limit: String(DIRECTORY_PAGE_SIZE + 1), offset: String((p.page - 1) * DIRECTORY_PAGE_SIZE) });
  if (p.search) q.set('search', p.search);
  return `?${q.toString()}`;
}

export function pageHref(p: DirectoryParams, page: number): string {
  const q = new URLSearchParams({ status: p.status, page: String(page) });
  if (p.search) q.set('q', p.search);
  return `/dashboard/loyalty/customers?${q.toString()}`;
}
