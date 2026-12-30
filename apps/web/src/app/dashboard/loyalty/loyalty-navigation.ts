/** TPAS-07: presentation hierarchy over the existing authorized route inventory.
 * Deep links, page gates and API permissions are deliberately unchanged.
 */
export type SubnavKey = 'accounts' | 'customers' | 'segments' | 'programme' | 'card' | 'automation' | 'kiosks' | 'integrations' | 'communications'
  | 'analytics' | 'tiers' | 'rewards' | 'purchases' | 'redeem' | 'customerQr' | 'settlements' | 'settings';

export interface LoyaltyEntry { href: string; key: SubnavKey }
export type LoyaltySectionKey = 'sectionOverview' | 'sectionProgrammes' | 'sectionMembers' | 'sectionCardsRewards' | 'sectionActivity';
export interface LoyaltySection { key: LoyaltySectionKey; href: string; entries: LoyaltyEntry[]; matchHrefs: string[] }

export const LOYALTY_OVERVIEW = '/dashboard/loyalty';
export const LOYALTY_OVERVIEW_LEGACY = '/dashboard/loyalty/overview';

/** Keep legacy URLs; surface secondary features from the business navigation rather than inside Loyalty. */
export const RELOCATED_LOYALTY_KEYS: readonly SubnavKey[] = ['segments', 'communications', 'automation', 'integrations', 'kiosks', 'analytics'];
export const RELOCATED_LOYALTY_HREFS = ['/dashboard/loyalty/segments', '/dashboard/loyalty/communications', '/dashboard/loyalty/automation',
  '/dashboard/loyalty/integrations', '/dashboard/loyalty/kiosks', '/dashboard/loyalty/analytics'] as const;

const GROUPS: readonly { key: LoyaltySectionKey; keys: readonly SubnavKey[] }[] = [
  { key: 'sectionProgrammes', keys: ['programme', 'tiers', 'settings'] },
  { key: 'sectionMembers', keys: ['accounts', 'customers'] },
  { key: 'sectionCardsRewards', keys: ['card', 'rewards', 'redeem'] },
  { key: 'sectionActivity', keys: ['purchases', 'settlements'] },
];

export function relocatedLoyaltyEntries(entries: readonly LoyaltyEntry[]): LoyaltyEntry[] {
  return entries.filter((entry) => RELOCATED_LOYALTY_KEYS.includes(entry.key));
}

/** Only authorized child entries can become links. A section with no accessible children is absent.
 * Serve Customers is already a first-class business destination and is deliberately not duplicated.
 */
export function groupLoyaltyNavigation(entries: readonly LoyaltyEntry[], includeOverview: boolean): LoyaltySection[] {
  const overview: LoyaltySection[] = includeOverview
    ? [{ key: 'sectionOverview', href: LOYALTY_OVERVIEW, entries: [], matchHrefs: [LOYALTY_OVERVIEW, LOYALTY_OVERVIEW_LEGACY] }]
    : [];
  return [
    ...overview,
    ...GROUPS.flatMap(({ key, keys }) => {
      const children = keys.flatMap((childKey) => entries.filter((entry) => entry.key === childKey));
      const first = children[0];
      if (!first) return [];
      return [{ key, href: first.href, entries: children, matchHrefs: [
        ...children.map((child) => child.href),
        ...(children.some((child) => child.key === 'programme') ? ['/dashboard/loyalty/starter'] : []),
      ] }];
    }),
  ];
}

export function matchesLoyaltyRoute(pathname: string, href: string): boolean {
  return pathname === href || (href !== LOYALTY_OVERVIEW && pathname.startsWith(href + '/'));
}

/** Pick the longest authorized prefix, including child routes; never mark two groups active. */
export function activeLoyaltyHref<T extends { href: string; matchHrefs?: readonly string[] }>(pathname: string, items: readonly T[]): string | undefined {
  let best: { href: string; length: number } | undefined;
  for (const item of items) {
    for (const href of item.matchHrefs ?? [item.href]) {
      if (matchesLoyaltyRoute(pathname, href) && (!best || href.length > best.length)) best = { href: item.href, length: href.length };
    }
  }
  return best?.href;
}
