/**
 * B2B-EXT-05A: the FREE discoverability preview, as a strict ALLOWLIST.
 *
 * Free (every participating business): a published business is discoverable and basic search works. The preview carries only the fields below. Everything else
 * (the full description, the website, location labels such as a street or branch name, and any contact card, catalogue or inquiry data added later) is full commercial
 * information that needs Growth or higher (`b2b_commercial`). Because the projection is an allowlist, a field added to the service later is NOT exposed to a free
 * business until it is listed here on purpose, and internal identifiers (revision ids, anything not listed) never leave the service. Pure: no I/O.
 *
 * An entitled caller (or any caller while entitlement enforcement is off) receives the existing response unchanged.
 */
const PREVIEW_ENTRY_KEYS = ['businessId', 'handle', 'categoryId', 'category', 'displayName', 'summary', 'publishedAt', 'available'] as const;
const PREVIEW_LOCATION_KEYS = ['kind', 'city', 'region', 'countryCode'] as const;
/** The preview summary is capped so it can never carry the full description in disguise. */
export const PREVIEW_SUMMARY_MAX = 200;

type Loose = Record<string, unknown>;

function pick(source: Loose, keys: readonly string[]): Loose {
  const out: Loose = {};
  if (source === null || typeof source !== 'object') return out;
  for (const key of keys) if (Object.prototype.hasOwnProperty.call(source, key)) out[key] = source[key];
  return out;
}

export function previewEntry<T extends Loose>(entry: T): Loose {
  const out = pick(entry, PREVIEW_ENTRY_KEYS);
  if (typeof out.summary === 'string' && out.summary.length > PREVIEW_SUMMARY_MAX) out.summary = `${out.summary.slice(0, PREVIEW_SUMMARY_MAX - 1)}…`;
  const locations = Array.isArray(entry.locations) ? (entry.locations as Loose[]) : [];
  out.locations = locations.filter((location) => location !== null && typeof location === 'object').map((location) => pick(location, PREVIEW_LOCATION_KEYS));
  return out;
}

/** `search()` result: entries are projected; categories and paging are navigation data and pass through. */
export function previewSearch<T extends { data: Loose[] }>(result: T): Omit<T, 'data'> & { data: Loose[] } {
  return { ...result, data: result.data.map((entry) => previewEntry(entry)) };
}
