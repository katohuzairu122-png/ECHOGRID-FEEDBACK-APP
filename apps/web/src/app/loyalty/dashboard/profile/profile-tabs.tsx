'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';

export interface ProfileTab {
  href: string;
  label: string;
}

/**
 * PROF-03: the "My profile" section tabs. Each tab is a real page (own URL, back button, deep link), not an in-page anchor. The active
 * tab is derived from the path and announced with aria-current; the row scrolls sideways on narrow screens instead of wrapping.
 */
export function ProfileTabs({ tabs, label, baseHref }: { tabs: ProfileTab[]; label: string; baseHref: string }) {
  const pathname = usePathname().replace(/\/+$/, '');
  return (
    <nav aria-label={label} className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <ul className="flex min-w-max gap-1 border-b border-neutral-200">
        {tabs.map((tab) => {
          const active = tab.href === baseHref ? pathname === baseHref : pathname === tab.href || pathname.startsWith(`${tab.href}/`);
          return (
            <li key={tab.href}>
              <Link
                href={tab.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  '-mb-px inline-block whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600',
                  active ? 'border-brand-600 text-brand-700' : 'border-transparent text-neutral-600 hover:text-neutral-900',
                )}
              >
                {tab.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
