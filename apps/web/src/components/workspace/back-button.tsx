'use client';

import type { MouseEvent } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';

/**
 * Parent route of a workspace path, or null on the workspace home (no back button there). Pure and derived only from
 * the current pathname, so the fallback is always a same-origin internal path.
 */
export function workspaceParentPath(pathname: string, home: string): string | null {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === home || clean === '/') return null;
  const parent = clean.slice(0, clean.lastIndexOf('/')) || '/';
  const root = home.split('/').slice(0, 2).join('/');
  // Never climb above the workspace root; a top-level destination falls back to the workspace home.
  return parent === root || !parent.startsWith(root + '/') ? home : parent;
}

/**
 * Top-of-page back navigation. Uses real history when the previous entry is on this site, otherwise the parent
 * route. The arrow is mirrored in right-to-left languages. Presentation only.
 */
export function BackButton({ home, label, compact = false, roots = [] }: { home: string; label: string; compact?: boolean; /** Root-level destinations (the primary navigation): no backward arrow is shown on them. */ roots?: string[] }) {
  const pathname = usePathname();
  const router = useRouter();
  const fallback = workspaceParentPath(pathname, home);
  if (!fallback || roots.includes(pathname.replace(/\/+$/, ''))) return null;

  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    let sameOrigin = false;
    try {
      sameOrigin =
        window.history.length > 1 &&
        document.referrer !== '' &&
        new URL(document.referrer).origin === window.location.origin;
    } catch {
      sameOrigin = false;
    }
    if (sameOrigin) {
      event.preventDefault();
      router.back();
    }
  };

  return (
    <Link
      href={fallback}
      onClick={onClick}
      data-testid="back-button"
      className={compact ? 'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-current/20 hover:bg-current/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600' : "mb-4 inline-flex min-h-11 items-center gap-2 rounded-md px-1 text-sm font-medium text-current underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"}
    >
      <svg
        aria-hidden="true"
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="rtl:rotate-180"
      >
        <path d="M15 18l-6-6 6-6" />
      </svg>
      <span className={compact ? 'sr-only' : undefined}>{label}</span>
    </Link>
  );
}
