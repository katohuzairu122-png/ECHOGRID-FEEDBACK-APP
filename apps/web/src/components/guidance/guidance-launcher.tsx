'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { tutorialForPath } from '@/lib/guidance/registry';
import { HELP_ROUTES, RESUME_QUERY } from '@/lib/guidance/routes';
import { OPEN_REPORT_EVENT } from '@/lib/quality-report-routes';
import { useGuidance } from './guidance-provider';

const item = 'flex min-h-11 w-full items-center rounded-md px-3 text-start text-sm hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-brand-600';

/**
 * UGS-01G: the contextual help action in the page header (GLOBAL-UX-02-OD-03 allows contextual action icons there). A compact menu: learn the
 * current page, continue getting started, or open Help & Tutorials. It offers only tutorials the server marked eligible for this account.
 */
export function GuidanceLauncher() {
  const guidance = useGuidance();
  const t = useTranslations('loyalty.guidance');
  const report = useTranslations('common.reportIssue');
  const actions = useTranslations('common.actions');
  const locale = useLocale();
  const pathname = usePathname() ?? '/';
  const [open, setOpen] = useState(false);
  const [canReport, setCanReport] = useState(false);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const menuId = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => { setOpen(false); }, [pathname]);
  // One floating help button: it lives on the page itself (not in the header), and tells the Report an issue button to step aside.
  useEffect(() => {
    setHost(document.body);
    document.body.dataset.helpLauncher = '1';
    return () => { delete document.body.dataset.helpLauncher; };
  }, []);
  // Offered only where the panel is actually mounted (control on, not an excluded page).
  useEffect(() => { if (open) setCanReport(!!document.querySelector('[data-testid="report-issue"]')); }, [open]);
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { setOpen(false); button.current?.focus(); } };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onPointer); document.removeEventListener('keydown', onKey); };
  }, [open]);

  if (!guidance) return null;
  const tutorial = tutorialForPath(pathname, guidance.eligible);
  const inline = guidance.workspace === 'business' && (pathname === '/dashboard/loyalty' || pathname === '/dashboard/loyalty/overview');
  const resume = guidance.gettingStarted && !guidance.gettingStarted.complete ? guidance.gettingStarted : null;

  const launcher = (
    <div ref={root} className={inline ? "relative shrink-0 z-40 print:hidden [body[data-report-open]_&]:hidden" : "fixed bottom-[calc(8.5rem+env(safe-area-inset-bottom))] end-3 z-40 print:hidden lg:bottom-16 [body[data-report-open]_&]:hidden"} data-guide="guidance-launcher">
      {open ? (
        <div id={menuId} className={`absolute end-0 w-64 max-w-[calc(100vw-1.5rem)] rounded-lg border border-neutral-200 bg-white p-1 text-neutral-900 shadow-lg ${inline ? "top-full mt-2" : "bottom-full mb-2"}`}>
          {tutorial ? (
            <button type="button" className={item} onClick={() => { setOpen(false); guidance.start(tutorial.id); }}>{t('launcher.learnPage')}</button>
          ) : (
            <p className="px-3 py-2 text-sm text-neutral-600">{t('launcher.noTutorial')}</p>
          )}
          {resume ? <Link className={item} href={`${resume.href}?${RESUME_QUERY}`}>{t('resume')}</Link> : null}
          <Link className={item} href={HELP_ROUTES[guidance.workspace]}>{t('launcher.center')}</Link>
          {guidance.workspace === 'customer' ? <Link className={item} href="/loyalty/dashboard/support">{t('center.support.contact')}</Link> : <Link className={item} href="/dashboard/support">{t('center.support.contact')}</Link>}
          {canReport ? (
            <button type="button" className={item} onClick={() => { setOpen(false); window.dispatchEvent(new Event(OPEN_REPORT_EVENT)); }}>{report('title')}</button>
          ) : null}
          {locale !== 'en' ? <Link className={item} href={`/language-review?locale=${locale}`}>{report('categories.WRONG_TRANSLATION')}</Link> : null}
          <button type="button" className={`${item} border-t border-neutral-200 text-neutral-700`} onClick={() => { setOpen(false); button.current?.focus(); }}>{actions('cancel')}</button>
        </div>
      ) : null}
      <button
        ref={button}
        type="button"
        aria-label={t('launcher.label')}
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((value) => !value)}
        data-testid="help-launcher-button"
        className={inline ? "inline-flex size-11 items-center justify-center rounded-full border border-current/20 text-lg font-semibold hover:bg-current/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600" : "inline-flex size-11 items-center justify-center rounded-full border border-neutral-300 bg-white text-lg font-semibold text-neutral-900 shadow-sm hover:bg-neutral-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"}
      >
        <span aria-hidden="true">{open ? '\u00d7' : '?'}</span>
      </button>
    </div>
  );
  return inline ? launcher : host ? createPortal(launcher, host) : null;
}
