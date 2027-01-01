'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { NETWORK_NAV, activeNetworkEntry, type NetworkNavId } from '@/lib/network-navigation';

/**
 * TSL-UX-B2B-R01A: the persistent contextual panel of the Business Network workspace (desktop, 1024 px and up; below that the same destinations
 * are in the header menu). Links do not prefetch: a prefetch renders the destination on the server, which would make merely showing the menu cost API reads. The active destination comes from the route alone; collapsing is local state and never makes a request. Labels are
 * translated and permission-filtered on the server, so this component only presents them.
 */
export function NetworkContextNav({ title, label, collapseLabel, expandLabel, items }: {
  title: string; label: string; collapseLabel: string; expandLabel: string; items: readonly { id: NetworkNavId; href: string; label: string }[];
}) {
  const pathname = usePathname() ?? '';
  const [collapsed, setCollapsed] = useState(false);
  const active = activeNetworkEntry(pathname, NETWORK_NAV.filter((entry) => items.some((item) => item.id === entry.id)))?.id;
  return (
    <aside data-testid="network-context-nav" data-collapsed={collapsed ? 'true' : 'false'} className="hidden shrink-0 lg:block">
      <div className={`sticky top-4 flex flex-col gap-2 rounded-xl border border-neutral-200 bg-white p-2 ${collapsed ? 'w-12' : 'w-60'}`}>
        <div className="flex items-center justify-between gap-2 px-1">
          {!collapsed && <p className="truncate text-base font-semibold">{title}</p>}
          <button type="button" onClick={() => setCollapsed((value) => !value)} aria-expanded={!collapsed} aria-controls="network-context-list"
            aria-label={collapsed ? expandLabel : collapseLabel} data-testid="network-context-toggle"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-2">
            <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="rtl:rotate-180">
              {collapsed ? <path d="M9 6l6 6-6 6" /> : <path d="M15 6l-6 6 6 6" />}
            </svg>
          </button>
        </div>
        <nav aria-label={label} id="network-context-list" hidden={collapsed}>
          <ul className="flex flex-col gap-1">
            {items.map((item) => (
              <li key={item.id}>
                <Link href={item.href} prefetch={false} aria-current={active === item.id ? 'page' : undefined} data-testid={`network-nav-${item.id}`}
                  className="flex min-h-10 items-center rounded-md px-3 text-sm font-medium hover:bg-neutral-100 aria-[current=page]:bg-brand-50 aria-[current=page]:font-semibold aria-[current=page]:text-brand-800 focus-visible:outline-2 focus-visible:outline-offset-2">
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </aside>
  );
}
