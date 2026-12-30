'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { featureMenuFor } from '@/lib/feature-menus';
import { crossesCameraBoundary, isCameraPath } from '@/lib/camera-routes';

/**
 * GUIDED-UX-01B: the contextual action icon (allowed in the standard header by GLOBAL-UX-02-OD-03) that opens the current feature's own
 * destinations as a sheet. It lists only the feature's sections, never a second site map, and only when the feature root is in the caller's
 * permission-filtered navigation. Below 1024 px only; wider screens keep the section tabs on the page.
 */
/** A feature menu whose already permission-filtered, already translated destinations are computed on the server (Loyalty, Community). */
export interface ServerFeatureMenu { id: string; root: string; label: string; entries: readonly { href: string; label: string; matchHrefs?: readonly string[] }[]; excludedHrefs?: readonly string[] }
const matches = (pathname: string, href: string) => pathname === href || pathname.startsWith(href + '/');

export function FeatureMenu({ authorizedHrefs, menus = [] }: { authorizedHrefs: readonly string[]; menus?: readonly ServerFeatureMenu[] }) {
  const pathname = usePathname() ?? '';
  const server = menus.find((m) => (matches(pathname, m.root) || m.entries.some((entry) => entry.matchHrefs?.some((href) => matches(pathname, href)))) &&
    !m.excludedHrefs?.some((href) => matches(pathname, href)) && authorizedHrefs.includes(m.root) && m.entries.length > 0);
  const def = server ? null : featureMenuFor(pathname, authorizedHrefs);
  const [open, setOpen] = useState(false);
  const tn = useTranslations('dashboard.surveys.nav');
  const tf = useTranslations('loyalty.surveyFormats.nav');
  const tc = useTranslations('common.actions');
  useEffect(() => { setOpen(false); }, [pathname]);
  if (!def && !server) return null;
  const label = (source: string, key: string) => (source === 'surveyFormatsNav' ? tf(key as 'create' | 'insights') : tn(key as 'overview'));
  const menuLabel = server ? server.label : tn('label');
  const root = server ? server.root : (def?.root ?? '');
  const rows: readonly { href: string; text: string; matchHrefs?: readonly string[] }[] = server
    ? server.entries.map((e) => ({ href: e.href, text: e.label, ...(e.matchHrefs ? { matchHrefs: e.matchHrefs } : {}) }))
    : (def?.entries ?? []).map((e) => ({ href: e.href, text: label(e.source, e.key) }));
  let active: { href: string; length: number } | undefined;
  for (const row of rows) {
    for (const href of row.matchHrefs ?? [row.href]) {
      if ((pathname === href || (href !== root && matches(pathname, href))) && (!active || active.length < href.length)) active = { href: row.href, length: href.length };
    }
  }
  const current = active?.href;
  // Overview has no in-body primary tabs at any width; its feature menu is therefore also available on desktop.
  const loyaltyOverview = server?.id === 'loyalty' && (pathname === root || pathname === root + '/overview');
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={menuLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid="feature-menu-button"
        className={`inline-flex h-11 min-w-11 shrink-0 items-center justify-center rounded-full border border-current/20 hover:bg-current/10 focus-visible:outline-2 focus-visible:outline-offset-2 ${loyaltyOverview ? "" : "lg:hidden"}`}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
      </button>
      <DialogContent
        data-testid="feature-menu"
        className="max-sm:bottom-0 max-sm:left-0 max-sm:top-auto max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-b-none"
      >
        <DialogTitle>{menuLabel}</DialogTitle>
        <nav aria-label={menuLabel} className="mt-3">
          <ul className="flex flex-col">
            {rows.map((e) => {
              const NavigationLink = isCameraPath(e.href) || crossesCameraBoundary(pathname, e.href) ? 'a' : Link;
              return (
                <li key={e.href}>
                  <NavigationLink
                    href={e.href}
                    onClick={() => setOpen(false)}
                    aria-current={current === e.href ? 'page' : undefined}
                    className="flex min-h-11 items-center rounded-md px-3 text-sm font-medium hover:bg-neutral-100 aria-[current=page]:bg-neutral-100 focus-visible:outline-2"
                  >
                    {e.text}
                  </NavigationLink>
                </li>
              );
            })}
          </ul>
        </nav>
        <button type="button" onClick={() => setOpen(false)} className="mt-4 min-h-11 rounded-md border border-neutral-300 px-4 text-sm">{tc('close')}</button>
      </DialogContent>
    </Dialog>
  );
}
