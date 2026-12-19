'use client';

import { usePathname } from 'next/navigation';
import { ResponsiveNav } from '@/components/ds/responsive-nav';

export interface ProfileTab {
  href: string;
  label: string;
}

/**
 * PROF-03 / GLOBAL-UX-02: the "My profile" section tabs. Each tab is a real page (own URL, back button, deep link). The active tab is derived from
 * the path and announced with aria-current. Rendered by the shared ResponsiveNav: a dropdown on a phone (never a sideways-scrolling row that can
 * overflow the page), tabs from 640 px.
 */
export function ProfileTabs({ tabs, label, baseHref }: { tabs: ProfileTab[]; label: string; baseHref: string }) {
  const pathname = usePathname().replace(/\/+$/, '');
  return (
    <ResponsiveNav
      label={label}
      items={tabs.map((tab) => ({
        href: tab.href,
        label: tab.label,
        current: tab.href === baseHref ? pathname === baseHref : pathname === tab.href || pathname.startsWith(`${tab.href}/`),
      }))}
    />
  );
}
