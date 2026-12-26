export interface AccountHubItem { key: string; href: string }

const BASE = '/loyalty/dashboard/profile';

/** GCLAP-01 block D: the account list. Only destinations that already exist; account management follows its own feature switch. */
export function accountHubItems(deletionEnabled: boolean): AccountHubItem[] {
  return [
    { key: 'personal', href: BASE },
    { key: 'contact', href: `${BASE}/account` },
    { key: 'linked', href: `${BASE}#linked-accounts` },
    { key: 'security', href: `${BASE}/security` },
    { key: 'devices', href: `${BASE}/devices` },
    { key: 'privacy', href: `${BASE}/privacy` },
    { key: 'notifications', href: `${BASE}/notifications` },
    { key: 'appearance', href: `${BASE}/appearance` },
    { key: 'language', href: `${BASE}/language` },
    { key: 'terms', href: '/legal' },
    { key: 'help', href: `${BASE}/help` },
    ...(deletionEnabled ? [{ key: 'manage', href: `${BASE}/manage` }] : []),
  ];
}
