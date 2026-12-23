'use client';

import { useActionState, useEffect, useId, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { QUALITY_ANONYMOUS_DESCRIPTION_MAX, QUALITY_DESCRIPTION_MAX, QUALITY_REPORT_CATEGORIES, QUALITY_CONFIDENTIAL_CATEGORY, QUALITY_TEXT_CATEGORIES, type QualityDeviceCategory } from '@echo-grid-feedback/shared-types/src/quality-report-constants';
import { Button, Select, Textarea } from '@/components/ui';
import { isAnonymousReportRoute, isReportPanelExcludedRoute } from '@/lib/quality-report-routes';
import { submitQualityReportAction, type QualityReportState } from '@/lib/actions/quality-report';
import { OPEN_REPORT_EVENT } from '@/lib/quality-report-routes';

const INITIAL: QualityReportState = {};

function detectDevice(): QualityDeviceCategory {
  try {
    if (window.matchMedia('(display-mode: standalone)').matches) return 'installed_app';
    const w = window.innerWidth;
    return w < 640 ? 'phone' : w < 1024 ? 'tablet' : 'desktop';
  } catch { return 'unknown'; }
}

/**
 * QUALITY-01: a small, non-modal "Report an issue" panel. It never covers the page by itself, never traps focus, and never blocks anything the person
 * is doing: it opens only when asked and the page stays usable. Fields are controlled and the form remounts after each completed action (React 19 resets
 * uncontrolled fields after an action, which would lose what the person typed after a failure). The panel only shows what will be sent.
 */
export function ReportIssuePanel({ anonymous = false, attachments = false }: { anonymous?: boolean; attachments?: boolean } = {}) {
  const t = useTranslations('common.reportIssue');
  const pathname = usePathname() ?? '/';
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');
  const [textKey, setTextKey] = useState('');
  const [device, setDevice] = useState<QualityDeviceCategory>('unknown');
  const [epoch, setEpoch] = useState(0);
  const [shotError, setShotError] = useState(false);
  const [state, action, pending] = useActionState(submitQualityReportAction, INITIAL);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const wasOpen = useRef(false);
  const id = useId();

  // The help menu (UGS-01G) can ask for the panel to open, so there is one help entry point on a phone.
  useEffect(() => {
    const onRequest = () => setOpen(true);
    window.addEventListener(OPEN_REPORT_EVENT, onRequest);
    return () => window.removeEventListener(OPEN_REPORT_EVENT, onRequest);
  }, []);
  // While the panel is open the help button steps aside (they share one corner).
  useEffect(() => {
    if (open) document.body.dataset.reportOpen = '1'; else delete document.body.dataset.reportOpen;
    return () => { delete document.body.dataset.reportOpen; };
  }, [open]);
  useEffect(() => { if (open) { setDevice(detectDevice()); headingRef.current?.focus(); } }, [open]);
  // Focus returns to the trigger after the panel closes (the trigger is not mounted while the panel is open).
  useEffect(() => { if (!open && wasOpen.current) triggerRef.current?.focus(); wasOpen.current = open; }, [open]);
  useEffect(() => {
    if (state.ok) { setCategory(''); setDescription(''); setTextKey(''); }
    setEpoch((n) => n + 1);
  }, [state]);

  if (isReportPanelExcludedRoute(pathname) || (anonymous && !isAnonymousReportRoute(pathname))) return null;
  const maxChars = anonymous ? QUALITY_ANONYMOUS_DESCRIPTION_MAX : QUALITY_DESCRIPTION_MAX;
  const confidential = category === QUALITY_CONFIDENTIAL_CATEGORY || state.error === 'confidential';
  const message = state.ok === 'sent' ? (state.screenshot === 'not_saved' ? `${t('success')} ${t('screenshotNotSaved')}` : t('success')) : state.ok === 'duplicate' ? t('duplicate')
    : state.error === 'invalid' ? t('invalid') : state.error === 'limit' ? t('limit') : state.error === 'unavailable' ? t('unavailable') : null;
  const close = () => setOpen(false);

  // Below 1024 px the workspace bottom bar and the locked legal footer sit at the bottom edge: sit above both (and the safe area) so the button never covers its last tab.
  return (
    <div className="fixed bottom-[calc(8.5rem+env(safe-area-inset-bottom))] end-3 z-40 print:hidden lg:bottom-16" data-testid="report-issue">
      {!open ? (
        <button ref={triggerRef} type="button" onClick={() => setOpen(true)} aria-expanded={false} aria-controls={`${id}-panel`}
          className="rounded-full border border-neutral-300 bg-white px-4 py-2 text-sm font-medium text-neutral-900 shadow-sm hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 [body[data-help-launcher]_&]:hidden">
          {t('title')}
        </button>
      ) : (
        <section id={`${id}-panel`} aria-labelledby={`${id}-title`} onKeyDown={(e) => { if (e.key === 'Escape') close(); }}
          className="w-[min(22rem,calc(100vw-1.5rem))] max-h-[calc(100dvh-9rem)] overflow-y-auto lg:max-h-[80vh] rounded-lg border border-neutral-300 bg-white p-4 text-neutral-900 shadow-lg">
          <div className="flex items-start justify-between gap-2">
            <h2 id={`${id}-title`} ref={headingRef} tabIndex={-1} className="text-base font-semibold focus:outline-none">{t('title')}</h2>
            <button type="button" onClick={close} className="rounded px-2 py-1 text-sm text-neutral-700 hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600">{t('close')}</button>
          </div>
          <p className="mt-1 text-sm text-neutral-700">{t('intro')}</p>
          <form key={epoch} action={action} className="mt-3 space-y-3">
            <input type="hidden" name="route" value={pathname} />
            <input type="hidden" name="deviceCategory" value={device} />
            {anonymous && (
              <>
                {/* Honeypot: invisible and unreachable for people; a bot that fills every field is answered with a quiet success and nothing is stored. */}
                <div aria-hidden="true" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)', opacity: 0, pointerEvents: 'none' }}>
                  <input type="text" name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
                </div>
                <p role="note" className="rounded-md bg-neutral-50 p-3 text-xs text-neutral-800">{t('anonymousNote')}</p>
              </>
            )}
            <div>
              <label htmlFor={`${id}-category`} className="mb-1 block text-sm font-medium">{t('categoryLabel')}</label>
              <Select id={`${id}-category`} name="category" value={category} required onChange={(e) => setCategory(e.target.value)}>
                <option value="" disabled>{t('categoryLabel')}</option>
                {QUALITY_REPORT_CATEGORIES.map((c) => <option key={c} value={c}>{t(`categories.${c}`)}</option>)}
              </Select>
            </div>
            {confidential ? (
              <div role="status" className="rounded-md border border-neutral-300 p-3 text-sm">
                <p>{t('confidential')}</p>
                <Link href="/support" className="mt-2 inline-block font-medium underline">{t('confidentialLink')}</Link>
              </div>
            ) : (
              <>
                <div>
                  <label htmlFor={`${id}-description`} className="mb-1 block text-sm font-medium">{t('descriptionLabel')}</label>
                  <Textarea id={`${id}-description`} name="description" value={description} required minLength={5} maxLength={maxChars}
                    onChange={(e) => setDescription(e.target.value)} aria-describedby={`${id}-hint ${id}-count`} />
                  <p id={`${id}-hint`} className="mt-1 text-xs text-neutral-700">{t('descriptionHint')}</p>
                  <p id={`${id}-count`} className="text-xs text-neutral-700">{t('characters', { count: description.length, max: maxChars })}</p>
                </div>
                {(QUALITY_TEXT_CATEGORIES as readonly string[]).includes(category) && (
                  <div>
                    <label htmlFor={`${id}-key`} className="mb-1 block text-sm font-medium">{t('translationKeyLabel')}</label>
                    <input id={`${id}-key`} name="translationKey" value={textKey} maxLength={160} dir="ltr" autoComplete="off" spellCheck={false}
                      onChange={(e) => setTextKey(e.target.value)} aria-describedby={`${id}-key-hint`}
                      className="w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600" />
                    <p id={`${id}-key-hint`} className="mt-1 text-xs text-neutral-700">{t('translationKeyHint')}</p>
                  </div>
                )}
                {attachments && !anonymous && (
                  <div>
                    <label htmlFor={`${id}-shot`} className="mb-1 block text-sm font-medium">{t('screenshotLabel')}</label>
                    <input id={`${id}-shot`} name="screenshot" type="file" accept="image/png,image/jpeg" aria-describedby={`${id}-shot-hint`}
                      onChange={(e) => { const f = e.target.files?.[0]; const bad = !!f && (f.size > 2 * 1024 * 1024 || !['image/png', 'image/jpeg'].includes(f.type)); setShotError(bad); if (bad) e.target.value = ''; }}
                      className="block w-full text-sm text-neutral-900 file:me-3 file:rounded-md file:border file:border-neutral-300 file:bg-white file:px-3 file:py-1.5 file:text-sm" />
                    <p id={`${id}-shot-hint`} className="mt-1 text-xs text-neutral-700">{t('screenshotHint')}</p>
                    {shotError && <p role="alert" className="mt-1 text-xs text-red-700">{t('screenshotInvalid')}</p>}
                  </div>
                )}
                <div className="rounded-md bg-neutral-50 p-3 text-xs text-neutral-800">
                  <p className="font-medium">{t('contextTitle')}</p>
                  <p className="mt-1">{t('contextBody')}</p>
                  <p className="mt-1">{t('contextVersions')}</p>
                </div>
                <Button type="submit" disabled={pending || category === ''} className="w-full">{pending ? t('sending') : t('submit')}</Button>
              </>
            )}
          </form>
          {!anonymous && <Link href={pathname.startsWith('/loyalty') ? '/loyalty/dashboard/reports' : '/dashboard/reports'} className="mt-2 inline-block text-sm font-medium underline">{t('history.link')}</Link>}
          {/* Outside the remounted form so the live region persists and the announcement is not lost. */}
          <div aria-live="polite" role="status" className="mt-2 min-h-5 text-sm">{message}</div>
        </section>
      )}
    </div>
  );
}
