'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ComponentType, SVGProps } from 'react';
import { BarChartIcon, CommunityBubblesIcon, DocumentPenIcon, HandshakeIcon, NoticeBellIcon } from '@/components/brand/icons/community-icons';

export type CommunityTabIcon = 'community' | 'participation' | 'posts' | 'insights' | 'notices';

export interface CommunityTab {
  href: string;
  label: string;
  icon?: CommunityTabIcon;
}

const ICONS: Record<CommunityTabIcon, ComponentType<SVGProps<SVGSVGElement>>> = {
  community: CommunityBubblesIcon,
  participation: HandshakeIcon,
  posts: DocumentPenIcon,
  insights: BarChartIcon,
  notices: NoticeBellIcon,
};

/**
 * Internal sections of the one Community hub (COMMUNITY-HUB-UX-02). Not top-level navigation: a quiet row inside the page.
 * Phones: one equal-width cell per section (a grid, so nothing wraps, clips or scrolls at 320 px and the order mirrors in RTL), icons only,
 * each at least 44 px tall; the current section's name is shown once, below the row. From `sm` up there is room for the name beside each icon.
 * Every cell is a plain link to its own route (no intermediate screen), named by aria-label and a tooltip; the current one is marked with
 * aria-current and the Tentaship turquoise (brand) colours, which follow Day and Night.
 */
export function CommunityTabs({ items, label }: { items: CommunityTab[]; label: string }) {
  const pathname = usePathname();
  const active = items
    .filter((item) => pathname === item.href || pathname.startsWith(`${item.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0];
  return (
    <div data-guide="community-tabs">
      <nav aria-label={label} className="grid grid-cols-5 gap-1 border-b border-neutral-200 pb-2 sm:flex sm:gap-2">
        {items.map((item) => {
          const current = active?.href === item.href;
          const Icon = item.icon ? ICONS[item.icon] : null;
          return (
            <Link
              key={item.href}
              href={item.href}
              title={item.label}
              aria-label={item.label}
              aria-current={current ? 'page' : undefined}
              className={`inline-flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-md px-1 py-2 text-sm sm:px-3 ${
                current ? 'bg-brand-50 font-semibold text-brand-700' : 'text-neutral-600 hover:bg-neutral-50 hover:text-neutral-900'
              }`}
            >
              {Icon ? <Icon width={24} height={24} className="shrink-0" /> : null}
              <span className={Icon ? 'hidden sm:inline' : ''}>{item.label}</span>
            </Link>
          );
        })}
      </nav>
      {active ? <p data-testid="community-active-section" className="pt-2 text-sm font-semibold text-neutral-900 sm:hidden">{active.label}</p> : null}
    </div>
  );
}
