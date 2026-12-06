'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import styles from './cashier-workspace.module.css';

export interface CashierTab {
  href: string;
  label: string;
  icon: 'serve' | 'redeem' | 'device';
}

function TabIcon({ name }: { name: CashierTab['icon'] }) {
  return (
    <svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {name === 'serve' ? (
        <>
          <circle cx="12" cy="6" r="3" />
          <path d="M6 20v-2a6 6 0 0 1 12 0v2M5 5a2.5 2.5 0 0 0 0 5M19 5a2.5 2.5 0 0 1 0 5M2 18v-1a4 4 0 0 1 3-4M22 18v-1a4 4 0 0 0-3-4" />
        </>
      ) : name === 'redeem' ? (
        <>
          <rect x="3" y="3" width="6" height="6" rx="1" />
          <rect x="15" y="3" width="6" height="6" rx="1" />
          <rect x="3" y="15" width="6" height="6" rx="1" />
          <path d="M12 12h4v3h4v6h-3m-5-2v2m8-9v1M6 6h.01M18 6h.01M6 18h.01" />
        </>
      ) : (
        <>
          <rect x="2.5" y="3.5" width="19" height="13" rx="2" />
          <path d="M12 16.5v4m-5 0h10" />
        </>
      )}
    </svg>
  );
}

/** Primary cashier navigation: three destinations, with exactly one current page. */
export function CashierTabs({ tabs, label }: { tabs: CashierTab[]; label: string }) {
  const pathname = usePathname().replace(/\/+$/, '');
  return (
    <nav aria-label={label} className={styles.nav}>
      <ul className={styles.tabList}>
        {tabs.map((tab) => {
          const active = tab.href === '/cashier' ? pathname === tab.href : pathname === tab.href || pathname.startsWith(`${tab.href}/`);
          return (
            <li key={tab.href}>
              <Link href={tab.href} aria-current={active ? 'page' : undefined} className={styles.tab}>
                <TabIcon name={tab.icon} />
                <span>{tab.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
