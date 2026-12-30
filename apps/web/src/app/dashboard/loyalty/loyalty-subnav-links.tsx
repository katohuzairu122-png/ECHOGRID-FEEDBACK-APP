'use client';

import { usePathname } from 'next/navigation';
import { ResponsiveNav } from '@/components/ds/responsive-nav';
import { crossesCameraBoundary, isCameraPath } from '@/lib/camera-routes';
import { activeLoyaltyHref } from './loyalty-navigation';

interface LoyaltyNavItem {
  href: string;
  label: string;
  matchHrefs?: readonly string[];
  children?: readonly { href: string; label: string }[];
}

/** Five primary links; nested navigation is scoped to the active section.
 * Camera policy is document-scoped, so entering OR leaving a camera page uses a full load.
 */
export function LoyaltySubnavLinks({ items, label, detailLabel }: { items: LoyaltyNavItem[]; label: string; detailLabel?: string }) {
  const pathname = usePathname();
  const activeHref = activeLoyaltyHref(pathname, items);
  const children = items.find((item) => item.href === activeHref)?.children ?? [];
  const childHref = activeLoyaltyHref(pathname, children);
  const hard = (href: string) => isCameraPath(href) || crossesCameraBoundary(pathname, href);
  return (
    <div className="flex flex-col gap-2" data-testid="loyalty-sections">
      <ResponsiveNav
        label={label}
        variant="pills"
        items={items.map(({ href, label }) => ({ href, label, current: href === activeHref, hard: hard(href) }))}
      />
      {children.length > 1 && detailLabel ? (
        <ResponsiveNav label={detailLabel} items={children.map(({ href, label }) => ({ href, label, current: href === childHref, hard: hard(href) }))} />
      ) : null}
    </div>
  );
}
