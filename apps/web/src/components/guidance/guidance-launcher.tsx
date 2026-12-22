'use client';

import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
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
  const pathname = usePathname() ?? '/';
  const [open, setOpen] = useState(false);
  const [canReport, setCanReport] = useState(false);
  const menuId = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => { setOpen(false); }, [pathname]);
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
  const resume = guidance.gettingStarted && !guidance.gettingStarted.complete ? guidance.gettingStarted : null;

  return (
    <div ref={root} className="relative ms-auto shrink-0" data-guide="guidance-launcher">
      <button
        ref={button}
        type="button"
        aria-label={t('launcher.label')}
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-current/20 text-base font-semibold hover:bg-current/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
      >
        <span aria-hidden="true">?</span>
      </button>
      {open ? (
        <div id={menuId} className="absolute end-0 top-12 z-50 w-64 max-w-[calc(100vw-1.5rem)] rounded-lg border border-neutral-200 bg-white p-1 text-neutral-900 shadow-lg">
          {tutorial ? (
            <button type="button" className={item} onClick={() => { setOpen(false); guidance.start(tutorial.id); }}>{t('launcher.learnPage')}</button>
          ) : (
            <p className="px-3 py-2 text-sm text-neutral-600">{t('launcher.noTutorial')}</p>
          )}
          {resume ? <Link className={item} href={`${resume.href}?${RESUME_QUERY}`}>{t('resume')}</Link> : null}
          <Link className={item} href={HELP_ROUTES[guidance.workspace]}>{t('launcher.center')}</Link>
          {canReport ? (
            <button type="button" className={item} onClick={() => { setOpen(false); window.dispatchEvent(new Event(OPEN_REPORT_EVENT)); }}>{report('title')}</button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
