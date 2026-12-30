'use client';

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Logo } from '@/components/brand';
import { LandingIcon, type LandingIconName } from '@/components/landing/landing-icon';
import type { UnreadSource } from '@/lib/unread-store';
import { crossesCameraBoundary, isCameraPath } from '@/lib/camera-routes';
import { NavUnreadBadge, NavUnreadDot } from './nav-unread-badge';
import styles from './workspace.module.css';

export interface WorkspaceNavItem {
  href: string;
  label: string;
  icon: LandingIconName;
  /** Shows an unread-count badge on this item, fed by the shared poller in lib/unread-store. */
  badgeSource?: UnreadSource;
  /** Secondary destination belongs in the workspace menu, not the overview shortcut grid. */
  menuOnly?: boolean;
  /** An additional route owned by this item, for older deep-link URLs outside its subtree. */
  activePathPattern?: string;
  /**
   * Navigate with a full page load instead of a client-side transition. A document's Permissions-Policy is fixed when
   * it loads, so a client-side transition into a page that needs the camera keeps the previous page's policy (camera
   * denied) until a reload. Used for the QR scanner page (SEC-CASHIER-R2 F9).
   */
  hardNavigation?: boolean;
}

export interface WorkspaceNavGroup {
  id: string;
  label: string;
  hrefs: string[];
}

/** Only group already-authorized items. Unmapped items remain accessible, and no route is duplicated. */
export function groupWorkspaceItems(items: WorkspaceNavItem[], groups: WorkspaceNavGroup[]) {
  const seen = new Set<string>();
  const sections = groups.flatMap((group) => {
    const members = group.hrefs.flatMap((href) => {
      const item = items.find((entry) => entry.href === href);
      if (!item || seen.has(href)) return [];
      seen.add(href);
      return [item];
    });
    return members.length ? [{ id: group.id, label: group.label, items: members }] : [];
  });
  return { sections, remaining: items.filter((item) => !seen.has(item.href)) };
}

export function activeWorkspaceHref(pathname: string, items: WorkspaceNavItem[]) {
  return items
    .filter((item) =>
      pathname === item.href ||
      pathname.startsWith(item.href + '/') ||
      (item.activePathPattern !== undefined && new RegExp(item.activePathPattern).test(pathname)),
    )
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
}

/**
 * The workspace home link. For a cashier the home IS the camera page, so it must be a full page load like the
 * hardNavigation items; a client-side transition would keep the previous page's `camera=()` policy.
 */
function HomeLink({
  href,
  className,
  children,
  ...rest
}: {
  href: string;
  className?: string | undefined;
  children: ReactNode;
  'aria-label'?: string;
}) {
  const pathname = usePathname();
  return isCameraPath(href) || crossesCameraBoundary(pathname, href) ? (
    <a href={href} {...(className ? { className } : {})} {...rest}>
      {children}
    </a>
  ) : (
    <Link href={href} {...(className ? { className } : {})} {...rest}>
      {children}
    </Link>
  );
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Workspace navigation. Desktop: a fixed sidebar with every destination and the utilities (logout, install).
 * Small screens: a bottom bar with the first `primaryCount` destinations plus "More"; every remaining
 * destination AND the utilities (logout included) live in the More sheet. The sheet is a modal dialog: focus
 * moves into it, Tab is trapped, Escape/backdrop/close/navigation dismiss it and focus returns to the More
 * button. The utilities are pinned below a scrolling list, so logout stays on screen on short displays.
 * Presentation only: authorization remains in each layout and the API.
 */
export function WorkspaceNavigation({
  items,
  home,
  label,
  menuLabel,
  moreLabel,
  closeLabel = 'Close',
  primaryCount = 4,
  primaryHrefs,
  groups,
  menuHeader,
  persistentDarkChrome = false,
  equalTabs = false,
  utilities,
}: {
  items: WorkspaceNavItem[];
  home: string;
  label: string;
  menuLabel: string;
  moreLabel?: string;
  closeLabel?: string;
  primaryCount?: number;
  /** Pins specific destinations to the mobile bar (in this order); the rest go to the Menu sheet. */
  primaryHrefs?: string[];
  /** Optional presentation groups shared by desktop and mobile overflow. */
  groups?: WorkspaceNavGroup[];
  menuHeader?: ReactNode;
  /** Use the existing dark foreground tokens where the navigation chrome stays dark in Day mode. */
  persistentDarkChrome?: boolean;
  /** Five-tab mobile bars: every tab gets the same width and a long label wraps inside it instead of squeezing its neighbours. */
  equalTabs?: boolean;
  utilities: ReactNode;
}) {
  const pathname = usePathname();
  const active = activeWorkspaceHref(pathname, items);
  const more = moreLabel ?? menuLabel;
  const chromeTheme = persistentDarkChrome ? { 'data-ws-theme': 'dark' } : {};
  const pinned = primaryHrefs
    ? primaryHrefs.flatMap((href) => items.filter((item) => item.href === href))
    : null;
  const primary = pinned ?? items.slice(0, primaryCount);
  const overflow = pinned ? items.filter((item) => !pinned.includes(item)) : items.slice(primaryCount);
  const moreActive = overflow.some((item) => item.href === active);
  const overflowSources = overflow.flatMap((item) => (item.badgeSource ? [item.badgeSource] : []));

  const [open, setOpen] = useState(false);
  const sheetId = useId();
  const moreButton = useRef<HTMLButtonElement>(null);
  const sheet = useRef<HTMLDivElement>(null);

  const close = useCallback((restoreFocus = true) => {
    setOpen(false);
    if (restoreFocus) moreButton.current?.focus();
  }, []);

  // Navigating (or the route changing for any reason) dismisses the sheet.
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const first = sheet.current?.querySelector<HTMLElement>('nav a[href], ' + FOCUSABLE);
    first?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== 'Tab' || !sheet.current) return;
      const focusables = Array.from(sheet.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      );
      const firstEl = focusables[0];
      const lastEl = focusables[focusables.length - 1];
      if (!firstEl || !lastEl) return;
      if (event.shiftKey && document.activeElement === firstEl) {
        event.preventDefault();
        lastEl.focus();
      } else if (!event.shiftKey && document.activeElement === lastEl) {
        event.preventDefault();
        firstEl.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    // The sheet only exists below the desktop breakpoint: close it if the viewport grows past it.
    const query =
      typeof window.matchMedia === 'function' ? window.matchMedia('(min-width: 1024px)') : null;
    const onResize = () => {
      if (query?.matches) setOpen(false);
    };
    query?.addEventListener?.('change', onResize);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener('keydown', onKey);
      query?.removeEventListener?.('change', onResize);
    };
  }, [open, close]);

  const links = (subset: WorkspaceNavItem[], onNavigate?: () => void) =>
    subset.map((item) => {
      const content = (
        <>
          <LandingIcon name={item.icon} width={18} height={18} />
          <span>{item.label}</span>
          {item.badgeSource && <NavUnreadBadge source={item.badgeSource} />}
        </>
      );
      const current = active === item.href ? ('page' as const) : undefined;
      return item.hardNavigation || crossesCameraBoundary(pathname, item.href) ? (
        <a key={item.href} href={item.href} aria-current={current} {...(onNavigate ? { onClick: onNavigate } : {})}>
          {content}
        </a>
      ) : (
        <Link key={item.href} href={item.href} aria-current={current} {...(item.menuOnly ? { prefetch: false } : {})} {...(onNavigate ? { onClick: onNavigate } : {})}>
          {content}
        </Link>
      );
    });

  const groupedLinks = (subset: WorkspaceNavItem[], onNavigate?: () => void) => {
    if (!groups?.length) return links(subset, onNavigate);
    const { sections, remaining } = groupWorkspaceItems(subset, groups);
    return (
      <>
        {sections.map((group) => (
          <section key={group.id} className={styles.navGroup} aria-label={group.label}>
            <h3 className={styles.navGroupLabel}>{group.label}</h3>
            {links(group.items, onNavigate)}
          </section>
        ))}
        {links(remaining, onNavigate)}
      </>
    );
  };

  return (
    <>
      <aside className={styles.sidebar} {...chromeTheme}>
        <HomeLink className={styles.brand} href={home}>
          <Logo variant="dark" iconSize={35} />
        </HomeLink>
        <p className={styles.workspaceLabel}>{label}</p>
        {menuHeader && <div className="mb-4 border-b border-neutral-200 pb-4">{menuHeader}</div>}
        <nav aria-label={menuLabel}>{groupedLinks(items)}</nav>
        <div className={styles.utilities}>{utilities}</div>
      </aside>
      <header className={styles.mobileHeader} {...chromeTheme}>
        <HomeLink href={home} aria-label={label}>
          <Logo variant="dark" iconSize={28} />
        </HomeLink>
      </header>
      <nav className={styles.bottomNav} aria-label={label} {...chromeTheme} {...(equalTabs ? { 'data-equal-tabs': 'true' } : {})}>
        {links(primary)}
        <button
          ref={moreButton}
          type="button"
          className={styles.moreButton}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? sheetId : undefined}
          data-active={moreActive ? 'true' : undefined}
          onClick={() => (open ? close() : setOpen(true))}
        >
          <LandingIcon name="more" width={18} height={18} />
          <span>{more}</span>
          {overflowSources.length > 0 && <NavUnreadDot sources={overflowSources} />}
        </button>
      </nav>
      {open && (
        <div className={styles.sheetLayer}>
          <button
            type="button"
            className={styles.sheetBackdrop}
            aria-label={closeLabel}
            tabIndex={-1}
            onClick={() => close()}
          />
          <div
            id={sheetId}
            ref={sheet}
            role="dialog"
            aria-modal="true"
            aria-label={more}
            className={styles.sheet}
          >
            <div className={styles.sheetHeader}>
              <h2>{more}</h2>
              <button
                type="button"
                className={styles.sheetClose}
                aria-label={closeLabel}
                onClick={() => close()}
              >
                <LandingIcon name="close" width={20} height={20} />
              </button>
            </div>
            <nav aria-label={more} className={styles.sheetNav}>
              {menuHeader && (
                <div className="mb-3 border-b border-neutral-200 pb-3">{menuHeader}</div>
              )}
              {groupedLinks(overflow, () => setOpen(false))}
            </nav>
            <div className={styles.sheetUtilities}>{utilities}</div>
          </div>
        </div>
      )}
    </>
  );
}
