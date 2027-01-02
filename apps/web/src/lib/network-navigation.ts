/**
 * TSL-UX-B2B-R01A: the Business Network navigation registry. One list drives the desktop contextual panel, the mobile drawer and the header
 * menu, so a destination is declared once (parent workspace, child route, label key, permission, availability). It never grants access: each
 * route keeps its own server-side check, and `requires` only hides a destination whose own read is known to be unavailable.
 */
export const NETWORK_ROOT = '/dashboard/network';
export type NetworkNavId = 'discover' | 'procurement' | 'inquiries' | 'partnerships' | 'collaboration' | 'notifications' | 'overview' | 'settings';
export interface NetworkNavEntry {
  id: NetworkNavId;
  href: string;
  /** Path prefixes that make this entry the active one. The longest matching prefix wins, so a child route can belong to another entry. */
  owns: readonly string[];
  /** A path pattern for routes that cannot be listed as a prefix (a partnership id). */
  ownsPattern?: RegExp;
  permission: 'b2b:view';
}

export const NETWORK_NAV: readonly NetworkNavEntry[] = [
  { id: 'discover', href: NETWORK_ROOT, owns: [NETWORK_ROOT, `${NETWORK_ROOT}/business`, `${NETWORK_ROOT}/catalogue/discover`], permission: 'b2b:view' },
  { id: 'procurement', href: `${NETWORK_ROOT}/procurement`, owns: [`${NETWORK_ROOT}/procurement`], permission: 'b2b:view' },
  { id: 'inquiries', href: `${NETWORK_ROOT}/inquiries`, owns: [`${NETWORK_ROOT}/inquiries`], permission: 'b2b:view' },
  { id: 'partnerships', href: `${NETWORK_ROOT}/partnerships`, owns: [`${NETWORK_ROOT}/partnerships`], ownsPattern: /^\/dashboard\/network\/[0-9a-f]{8}-[0-9a-f-]{27}$/i, permission: 'b2b:view' },
  { id: 'collaboration', href: `${NETWORK_ROOT}/collaboration`, owns: [`${NETWORK_ROOT}/collaboration`], permission: 'b2b:view' },
  { id: 'notifications', href: `${NETWORK_ROOT}/notifications`, owns: [`${NETWORK_ROOT}/notifications`], permission: 'b2b:view' },
  { id: 'overview', href: `${NETWORK_ROOT}/overview`, owns: [`${NETWORK_ROOT}/overview`], permission: 'b2b:view' },
  { id: 'settings', href: `${NETWORK_ROOT}/settings`, owns: [`${NETWORK_ROOT}/settings`, `${NETWORK_ROOT}/catalogue`], permission: 'b2b:view' },
];

/** The entries this caller may see, by permission only: availability is each route's own server-side state, never a hidden link. */
export function networkEntries(permissions: ReadonlySet<string> | readonly string[]): readonly NetworkNavEntry[] {
  const has = (key: string) => (Array.isArray(permissions) ? (permissions as readonly string[]).includes(key) : (permissions as ReadonlySet<string>).has(key));
  return NETWORK_NAV.filter((entry) => has(entry.permission));
}

const within = (pathname: string, prefix: string) => pathname === prefix || pathname.startsWith(prefix + '/');

/** The active entry, derived from the route alone (no query, no client state): the entry with the longest matching prefix. */
export function activeNetworkEntry(pathname: string, entries: readonly NetworkNavEntry[] = NETWORK_NAV): NetworkNavEntry | undefined {
  let best: { entry: NetworkNavEntry; length: number } | undefined;
  for (const entry of entries) {
    const lengths = entry.owns.filter((prefix) => (prefix === NETWORK_ROOT ? pathname === NETWORK_ROOT : within(pathname, prefix))).map((prefix) => prefix.length);
    if (entry.ownsPattern?.test(pathname)) lengths.push(NETWORK_ROOT.length + 1);
    const length = Math.max(0, ...lengths);
    if (length > 0 && (!best || length > best.length)) best = { entry, length };
  }
  return best?.entry;
}

export const inNetworkWorkspace = (pathname: string) => within(pathname, NETWORK_ROOT);

/**
 * R01G (UWS-05 FINISH / RETURN): the authorised feature a Business Network notice belongs to. The API's notice carries only its event type, so the
 * destination is the owning route, never a guessed record. Unknown types get no link rather than a dead one.
 */
const PARTNERSHIP_NOTICE = /^(request_(received|cancelled|expired)|partnership_(established|terminated)|proposal_(received|responded)|message_received)$/;
export function noticeDestination(eventType: string): string | null {
  return PARTNERSHIP_NOTICE.test(eventType) ? '/dashboard/network/partnerships' : null;
}
