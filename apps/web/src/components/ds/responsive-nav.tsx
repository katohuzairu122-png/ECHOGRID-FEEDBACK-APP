import Link from 'next/link';
import type { ComponentProps } from 'react';

function Anchor({ hard, ...props }: ComponentProps<typeof Link> & { hard?: boolean | undefined }) {
  return hard ? <a {...(props as unknown as ComponentProps<'a'>)} /> : <Link {...props} />;
}

export interface ResponsiveNavItem {
  href: string;
  label: string;
  current: boolean;
  /** A full page load (the camera page's Permissions-Policy is fixed when the document loads). */ hard?: boolean;
}

/**
 * GLOBAL-UX-02D: tabs that become a dropdown when they cannot fit. Both forms are plain server-rendered links (deep links, history and refresh work,
 * no script needed); CSS switches between them at 640 px, so the controls can never overlap. Below the breakpoint a disclosure shows the current item
 * and lists the others; from the breakpoint a tab row is shown (and it still scrolls rather than overflow if long translations do not fit).
 */
export function ResponsiveNav({
  label,
  items,
  variant = 'tabs',
}: {
  label: string;
  items: ResponsiveNavItem[];
  variant?: 'tabs' | 'pills';
}) {
  const current = items.find((i) => i.current) ?? items[0];
  const linkBase =
    'inline-flex min-h-[var(--ds-control)] items-center px-3 text-[length:var(--ds-text-body)] focus-visible:outline-[length:2px] focus-visible:outline-offset-[-2px] focus-visible:outline-brand-600';
  const tab =
    variant === 'pills'
      ? `${linkBase} rounded-full border border-neutral-300 hover:bg-current/5 aria-[current=page]:border-brand-600 aria-[current=page]:font-semibold`
      : `${linkBase} border-b-2 border-transparent font-medium opacity-80 hover:opacity-100 aria-[current=page]:border-brand-600 aria-[current=page]:opacity-100`;
  return (
    <nav aria-label={label} data-testid="responsive-nav">
      <details className="relative sm:hidden" data-testid="responsive-nav-menu">
        <summary className="flex min-h-[var(--ds-control)] cursor-pointer list-none items-center justify-between gap-2 rounded-[var(--ds-radius)] border border-neutral-300 px-3 text-[length:var(--ds-text-body)] font-medium [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 truncate">{current?.label}</span>
          <span aria-hidden="true">▾</span>
        </summary>
        <ul className="absolute inset-x-0 z-20 mt-1 rounded-[var(--ds-radius)] border border-neutral-300 bg-white p-1 text-neutral-900 shadow-lg max-h-[min(60dvh,24rem)] overflow-y-auto overscroll-contain">
          {items.map((item) => (
            <li key={item.href}>
              <Anchor
                hard={item.hard}
                href={item.href}
                {...(item.current ? { 'aria-current': 'page' as const } : {})}
                className="flex min-h-[var(--ds-control)] items-center rounded px-3 text-[length:var(--ds-text-body)] hover:bg-current/5 aria-[current=page]:font-semibold"
              >
                {item.label}
              </Anchor>
            </li>
          ))}
        </ul>
      </details>
      <ul
        className={`hidden min-w-0 gap-1 sm:flex ${variant === 'tabs' ? 'overflow-x-auto border-b border-neutral-200' : 'flex-wrap'}`}
      >
        {items.map((item) => (
          <li key={item.href} className="shrink-0">
            <Anchor
              hard={item.hard}
              href={item.href}
              {...(item.current ? { 'aria-current': 'page' as const } : {})}
              className={tab}
            >
              {item.label}
            </Anchor>
          </li>
        ))}
      </ul>
    </nav>
  );
}
