'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { Logo } from '@/components/brand';
import styles from './workspace.module.css';

/** Visually hidden, still in the document and the accessibility tree. */
const DUPLICATE_HEADING_CSS = '#workspace-content h1:first-of-type{position:absolute!important;width:1px;height:1px;margin:-1px!important;padding:0!important;overflow:hidden;clip-path:inset(50%);white-space:nowrap}';

export interface ContextTitleItem { href: string; label: string }

/** The registry entry for a path: the longest href that is the path itself or one of its parents. Pure. */
export function titleForPath(pathname: string, items: ContextTitleItem[], fallback: string): string {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const match = items
    .filter((item) => clean === item.href || clean.startsWith(`${item.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0];
  return match?.label ?? fallback;
}

/**
 * GLOBAL-UX-02 / OD-03 1: the contextual header title. It names the CURRENT workspace (derived from the active route and the account's own
 * permission-filtered navigation registry), never the business or organisation. When the page body's first heading says the same thing, the body
 * heading stays in the document for assistive technology and the outline but is not shown a second time (one visible title).
 */
export function ContextTitle({ items, fallback, mobileBrand = false, brandTitle }: { items: ContextTitleItem[]; fallback: string; mobileBrand?: boolean; brandTitle?: string }) {
  const pathname = usePathname();
  const title = titleForPath(pathname, items, fallback);
  useEffect(() => {
    const main = document.querySelector('#workspace-content');
    if (!main) return;
    const wanted = title.trim().toLocaleLowerCase();
    // The repeated heading is hidden by a stylesheet this effect owns, never by changing attributes of React-rendered elements (that would be a hydration
    // mismatch while the page body is still being hydrated). The page body can arrive after the header, so the check repeats whenever it changes.
    const style = document.createElement('style');
    style.setAttribute('data-ctx-dup-style', '');
    document.head.appendChild(style);
    const apply = () => {
      const first = main.querySelector('h1');
      style.textContent = first && (first.textContent ?? '').trim().toLocaleLowerCase() === wanted ? DUPLICATE_HEADING_CSS : '';
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(main, { childList: true, subtree: true, characterData: true });
    return () => { observer.disconnect(); style.remove(); };
  }, [pathname, title]);
  const titleText = <p data-testid="context-title" data-guide="page-title" className="min-w-0 flex-1 truncate text-base font-semibold" title={title}>{title}</p>;
  // When the title IS the platform name, the compact logo line above it would repeat it, so it is omitted.
  if (!mobileBrand || (brandTitle !== undefined && title === brandTitle)) return titleText;
  // The compact identity occupies the existing title column, not an extra toolbar row.
  return (
    <div className="min-w-0 flex-1">
      <div className={styles.mobileBrandIdentity} data-testid="workspace-brand"><Logo variant="mono" iconSize={14} /></div>
      {titleText}
    </div>
  );
}
