/**
 * NGMP-06: the staff-workspace view of recent kiosk check-ins. Pure parsing and polling rules, shared by the panel and both read routes. The API is the authority
 * (flag, `loyalty:serve`, branch scope, recency, active membership); this only shapes what it returns and never invents a figure.
 */
export interface KioskCheckinItem {
  id: string;
  checkedInAt: string;
  displayName: string | null;
  tierName: string | null;
  points: number;
  redeemableRewardCount: number;
}

export type KioskCheckinsResponse =
  | { status: 'ok'; items: KioskCheckinItem[] }
  /** The feature is off (404), the session lost access (401/403) or anything else: the panel clears every customer and shows nothing. */
  | { status: 'unavailable' | 'denied' | 'error' };

export const KIOSK_CHECKINS_POLL_MS = 10_000;
export const KIOSK_CHECKINS_BACKOFF_MS = 30_000;
export const KIOSK_CHECKINS_TIMEOUT_MS = 8_000;

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);

/** Keeps only well-formed rows; a row with an unreadable figure is dropped rather than shown as zero. */
export function parseKioskCheckins(body: unknown): KioskCheckinItem[] | null {
  const raw = (body as { items?: unknown } | null)?.items;
  if (!Array.isArray(raw)) return null;
  const items: KioskCheckinItem[] = [];
  for (const row of raw as Array<Record<string, unknown>>) {
    const id = str(row?.id); const checkedInAt = str(row?.checkedInAt); const points = num(row?.points); const rewards = num(row?.redeemableRewardCount);
    if (!id || !checkedInAt || points === null || rewards === null) continue;
    items.push({ id, checkedInAt, displayName: str(row.displayName), tierName: str(row.tierName), points, redeemableRewardCount: rewards });
  }
  return items;
}

export function statusFor(httpStatus: number): 'unavailable' | 'denied' | 'error' {
  if (httpStatus === 404) return 'unavailable';
  if (httpStatus === 401 || httpStatus === 403) return 'denied';
  return 'error';
}
