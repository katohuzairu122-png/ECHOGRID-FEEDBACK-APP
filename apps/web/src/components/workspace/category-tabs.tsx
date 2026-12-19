'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

export interface CategoryTabsGroup { id: string; label: string; items: { href: string; label: string }[] }

/**
 * ADMIN-UX-01H/J: the contextual switcher. On a workspace that belongs to a multi-workspace category it shows that category's sibling workspaces as one
 * scrollable row, so moving between, say, account reports, appeals and content reports never needs the dashboard. The groups are computed by the server
 * layout from the registry for the signed-in role, so the row can only list workspaces the role may already open.
 */
export function CategoryTabs({ groups, label }: { groups: CategoryTabsGroup[]; label: string }) {
  const pathname = usePathname();
  let best: { group: CategoryTabsGroup; href: string } | null = null;
  for (const group of groups) {
    for (const item of group.items) {
      if ((pathname === item.href || pathname.startsWith(`${item.href}/`)) && (!best || item.href.length > best.href.length)) best = { group, href: item.href };
    }
  }
  if (!best || best.group.items.length < 2) return null;
  const active = best.href;
  return (
    <nav aria-label={`${label}: ${best.group.label}`} className="-mx-1 mb-3 overflow-x-auto" data-testid="category-tabs">
      <ul className="flex min-w-max gap-1 px-1">
        {best.group.items.map((item) => (
          <li key={item.href}>
            <Link
              href={item.href}
              {...(item.href === active ? { 'aria-current': 'page' as const } : {})}
              className="inline-flex min-h-11 items-center rounded-full border border-neutral-300 px-3 text-sm hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 aria-[current=page]:border-brand-600 aria-[current=page]:bg-brand-50 aria-[current=page]:font-semibold"
            >
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
