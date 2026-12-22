'use client';

import { usePathname } from 'next/navigation';
import { ResponsiveNav } from '@/components/ds/responsive-nav';
import { isCameraPath } from '@/lib/camera-routes';

interface LoyaltyNavItem { href: string; label: string }

/**
 * The Loyalty workspace sections, rendered by the shared ResponsiveNav (GLOBAL-UX-02): a dropdown on a phone, wrapping pills from 640 px, so a long
 * translated label or a long list can never overflow or hide a section behind a sideways scroll. The current page is the longest matching route.
 * A camera page (the customer-QR scanner) must be entered with a full page load: its Permissions-Policy is fixed when the document loads
 * (see lib/camera-routes.ts), so a client-side transition would leave the camera denied.
 */
export function LoyaltySubnavLinks({ items, label }: { items: LoyaltyNavItem[]; label: string }) {
  const pathname = usePathname();
  const activeHref = items
    .filter((item) => pathname === item.href || pathname.startsWith(`${item.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
  return (
    <div data-tutorial-target="loyalty-subnav">
    <ResponsiveNav
      label={label}
      variant="pills"
      items={items.map((item) => ({ ...item, current: item.href === activeHref, hard: isCameraPath(item.href) }))}
    />
    </div>
  );
}
