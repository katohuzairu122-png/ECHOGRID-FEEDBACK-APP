'use client';

import { ResponsiveNav } from '@/components/ds/responsive-nav';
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
    <div className="mb-3" data-testid="category-tabs">
      <ResponsiveNav variant="pills" label={`${label}: ${best.group.label}`} items={best.group.items.map((i) => ({ ...i, current: i.href === active }))} />
    </div>
  );
}
