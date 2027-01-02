'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

export type CommunityTabIcon = 'community' | 'participation' | 'posts' | 'insights' | 'notices';

export interface CommunityTab {
  href: string;
  label: string;
  icon?: CommunityTabIcon;
}

/** Same stroke convention as the shared feature icons (currentColor, 1.5 stroke); decorative, the accessible name comes from the link label. */
const PATHS: Record<CommunityTabIcon, ReactNode> = {
  community: <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v9a1.5 1.5 0 0 1-1.5 1.5H9l-4 4v-4H5.5A1.5 1.5 0 0 1 4 14.5v-9Z" />,
  participation: <><circle cx="9" cy="8.5" r="3" /><path d="M3.5 19c.6-3 2.7-4.5 5.5-4.5s4.9 1.5 5.5 4.5" /><circle cx="17" cy="9.5" r="2.3" /><path d="M16 14.6c2.4-.2 4 1 4.5 3.4" /></>,
  posts: <><path d="M6 3.5h9l3 3V20.5H6V3.5Z" /><path d="M9 11h6M9 14.5h6M9 7.5h3" /></>,
  insights: <path d="M5 20V11M12 20V5M19 20v-7" />,
  notices: <><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15L6 16.5Z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></>,
};

function TabIcon({ name }: { name: CommunityTabIcon }) {
  return <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">{PATHS[name]}</svg>;
}

/**
 * Internal sections of the one Community hub. Not top-level navigation: a quiet tab row inside the page, always on ONE line. Every tab is an
 * icon (its name stays as the accessible label and tooltip); the current section also shows its name so the location is never a guess.
 */
export function CommunityTabs({ items, label }: { items: CommunityTab[]; label: string }) {
  const pathname = usePathname();
  const active = items
    .filter((item) => pathname === item.href || pathname.startsWith(`${item.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
  return (
    <nav aria-label={label} data-guide="community-tabs" className="flex flex-nowrap items-center gap-1 overflow-x-auto border-b border-neutral-200 pb-2">
      {items.map((item) => {
        const current = active === item.href;
        return (
          <Link
            key={item.href}
            href={item.href}
            title={item.label}
            aria-label={item.label}
            aria-current={current ? 'page' : undefined}
            className={
              current
                ? 'inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-brand-50 px-3 py-2 text-sm font-semibold text-brand-700'
                : 'inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md px-3 py-2 text-sm text-neutral-600 hover:bg-neutral-50 hover:text-neutral-900'
            }
          >
            {item.icon ? <TabIcon name={item.icon} /> : null}
            {current || !item.icon ? <span>{item.label}</span> : null}
          </Link>
        );
      })}
    </nav>
  );
}
