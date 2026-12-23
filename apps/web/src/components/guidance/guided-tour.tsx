'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Button, Progress } from '@/components/ui';
import { useWorkspaceTheme } from '@/components/workspace/workspace-theme';
import { stepRoute, tutorialById, tutorialRevision } from '@/lib/guidance/registry';
import { useGuidance } from './guidance-provider';
import { consumeTourNavigation, requestTourNavigation } from '@/lib/guidance/navigation';

const MARGIN = 12;
const GAP = 10;
const TARGET_WAIT_MS = 1500;

interface Box { top: number; left: number; width: number; height: number }

function findTarget(id: string | undefined): HTMLElement | null {
  if (!id) return null;
  const nodes = document.querySelectorAll<HTMLElement>(`[data-guide="${CSS.escape(id)}"]`);
  for (const node of nodes) {
    const rect = node.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0 && node.getClientRects().length > 0) return node;
  }
  return null;
}

/** Chrome that is fixed to the viewport (sticky header, mobile bottom bar) so the card is never placed underneath it. */
function viewportInsets() {
  let top = 0;
  let bottom = 0;
  const height = window.innerHeight;
  for (const node of document.querySelectorAll<HTMLElement>('header, nav')) {
    const style = getComputedStyle(node);
    if (style.position !== 'fixed' && style.position !== 'sticky') continue;
    const rect = node.getBoundingClientRect();
    if (rect.height === 0 || rect.width < window.innerWidth / 2) continue;
    if (rect.top <= 1 && rect.bottom < height / 2) top = Math.max(top, rect.bottom);
    else if (rect.bottom >= height - 1 && rect.top > height / 2) bottom = Math.max(bottom, height - rect.top);
  }
  return { top, bottom };
}

/** The part of a box that is actually visible between the fixed chrome and the viewport edges, so a tall section is outlined where the person can see it. */
export function clipBox(box: Box, view: { width: number; height: number; top: number; bottom: number }): Box | null {
  const top = Math.max(box.top, view.top);
  const left = Math.max(box.left, 0);
  const bottom = Math.min(box.top + box.height, view.height - view.bottom);
  const right = Math.min(box.left + box.width, view.width);
  return bottom > top && right > left ? { top, left, width: right - left, height: bottom - top } : null;
}

/** Below the target when it fits, else above, else centred; always inside the visible area between fixed chrome. */
export function placeCard(target: Box | null, card: { width: number; height: number }, view: { width: number; height: number; top: number; bottom: number }) {
  const minTop = view.top + MARGIN;
  const maxTop = Math.max(minTop, view.height - view.bottom - card.height - MARGIN);
  const clampLeft = (left: number) => Math.min(Math.max(MARGIN, left), Math.max(MARGIN, view.width - card.width - MARGIN));
  if (!target) return { top: Math.min(Math.max(minTop, (view.height - card.height) / 2), maxTop), left: clampLeft((view.width - card.width) / 2) };
  const left = clampLeft(target.left + target.width / 2 - card.width / 2);
  const below = target.top + target.height + GAP;
  if (below + card.height <= view.height - view.bottom - MARGIN) return { top: Math.max(minTop, below), left };
  const above = target.top - GAP - card.height;
  if (above >= minTop) return { top: above, left };
  return { top: Math.min(Math.max(minTop, (view.height - card.height) / 2), maxTop), left: clampLeft((view.width - card.width) / 2) };
}

/**
 * UGS-01E: the contextual tutorial overlay. Modal: the page behind is dimmed and inert to the pointer while the card is open, focus moves into the
 * card and returns where it was on close, and Escape closes. It only highlights; it never clicks, types, submits or changes application data,
 * so cancelling has nothing to undo. A step whose target is missing (hidden on this screen size, unavailable feature) falls back to a centred
 * explanation instead of failing.
 */
export function GuidedTour() {
  const guidance = useGuidance();
  const t = useTranslations('loyalty.guidance');
  const copy = useTranslations('loyalty.guidance.tutorials');
  const router = useRouter();
  const pathname = usePathname() ?? '/';
  const headingId = useId();
  const theme = useWorkspaceTheme();
  const cardRef = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef<HTMLElement | null>(null);
  const expectedRoute = useRef<string | null>(null);
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const [searching, setSearching] = useState(true);
  const [box, setBox] = useState<Box | null>(null);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);

  const active = guidance?.state.active ?? null;
  const tutorial = active ? tutorialById(active.id) : undefined;
  const index = active && tutorial ? Math.min(active.step, tutorial.steps.length - 1) : 0;
  const step = tutorial?.steps[index];
  const route = tutorial ? stepRoute(tutorial, index) : null;
  const update = guidance?.update;

  const finish = useCallback((status: 'completed' | 'dismissed' | 'paused') => {
    if (!tutorial || !update) return;
    const revision = tutorialRevision(tutorial);
    update((s) => {
      const previous = s.tutorials[tutorial.id];
      const keepCompleted = previous?.status === 'completed' && previous.revision === revision;
      const record = status === 'paused'
        ? { status: keepCompleted ? 'completed' as const : 'in_progress' as const, step: index, revision }
        : { status: keepCompleted ? 'completed' as const : status, step: status === 'completed' ? tutorial.steps.length - 1 : index, revision };
      return { ...s, active: null, tutorials: { ...s.tutorials, [tutorial.id]: record } };
    });
  }, [tutorial, update, index]);

  const go = useCallback((next: number) => {
    if (!tutorial || !update) return;
    requestTourNavigation();
    const revision = tutorialRevision(tutorial);
    update((s) => ({
      ...s,
      active: { id: tutorial.id, step: next },
      tutorials: { ...s.tutorials, [tutorial.id]: { status: s.tutorials[tutorial.id]?.status === 'completed' && s.tutorials[tutorial.id]?.revision === revision ? 'completed' : 'in_progress', step: next, revision } },
    }));
  }, [tutorial, update]);

  // Cross-page steps: move to the step's page only when the person asked (start, Next or Back); their own navigation pauses the tour.
  useEffect(() => {
    if (!route) return;
    if (pathname === route) { consumeTourNavigation(); expectedRoute.current = null; return; }
    if (expectedRoute.current === route) return;
    if (consumeTourNavigation()) { expectedRoute.current = route; router.push(route); return; }
    finish('paused');
  }, [route, pathname, router, finish]);

  // Find the step's target once its page has rendered; give up after a short wait and fall back.
  useEffect(() => {
    setTarget(null);
    setSearching(true);
    if (!route || pathname !== route) return;
    const started = Date.now();
    let frame = 0;
    const look = () => {
      const found = findTarget(step?.target);
      if (found || Date.now() - started > TARGET_WAIT_MS || !step?.target) {
        setTarget(found);
        setSearching(false);
        if (found) {
          const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
          found.scrollIntoView?.({ block: found.getBoundingClientRect().height > window.innerHeight * 0.6 ? 'start' : 'center', inline: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
        }
        return;
      }
      frame = window.requestAnimationFrame(look);
    };
    look();
    return () => window.cancelAnimationFrame(frame);
  }, [route, pathname, step?.target, index]);

  // Track the target and place the card on scroll, resize and layout changes.
  useLayoutEffect(() => {
    if (searching) return;
    const measure = () => {
      const rect = target?.getBoundingClientRect();
      const insets = viewportInsets();
      const view = { width: window.innerWidth, height: window.innerHeight, ...insets };
      const full = rect && rect.width > 0 ? { top: rect.top, left: rect.left, width: rect.width, height: rect.height } : null;
      const next = full ? clipBox(full, view) : null;
      setBox(next);
      const card = cardRef.current?.getBoundingClientRect();
      setPosition(placeCard(next, { width: card?.width ?? 320, height: card?.height ?? 200 }, view));
    };
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, { passive: true, capture: true });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    if (target) observer?.observe(target);
    if (cardRef.current) observer?.observe(cardRef.current);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, { capture: true } as EventListenerOptions);
      observer?.disconnect();
    };
  }, [target, searching]);

  // Escape closes (pauses) the tutorial wherever focus is.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); finish('paused'); } };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [finish]);

  // Arrow keys step through (reading direction aware); only when focus is inside the card, so typing elsewhere is never intercepted.
  const onArrow = (event: React.KeyboardEvent) => {
    if (!tutorial || (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft')) return;
    if (!cardRef.current?.contains(event.target as Node)) return;
    const forward = (event.key === 'ArrowRight') === !(document.documentElement.dir === 'rtl' || getComputedStyle(document.documentElement).direction === 'rtl');
    event.preventDefault();
    if (forward) { if (index < tutorial.steps.length - 1) go(index + 1); else finish('completed'); }
    else if (index > 0) go(index - 1);
  };

  // Focus management: remember where focus was, move it into the card on every step, restore it on close.
  useEffect(() => {
    restoreFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => { restoreFocus.current?.focus?.({ preventScroll: true }); };
  }, []);
  useEffect(() => {
    if (!searching) cardRef.current?.querySelector<HTMLElement>('[data-tour-heading]')?.focus({ preventScroll: true });
  }, [searching, index]);

  if (!guidance || !tutorial || !step || !active) return null;
  const total = tutorial.steps.length;
  const last = index === total - 1;

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab') return;
    const focusable = Array.from(cardRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])') ?? []);
    if (!focusable.length) return;
    const first = focusable[0]!;
    const end = focusable[focusable.length - 1]!;
    if (event.shiftKey && (document.activeElement === first || document.activeElement === cardRef.current?.querySelector('[data-tour-heading]'))) { event.preventDefault(); end.focus(); }
    else if (!event.shiftKey && document.activeElement === end) { event.preventDefault(); first.focus(); }
  };

  return createPortal(
    <div data-testid="guided-tour" data-tutorial={tutorial.id} data-step={index + 1} className="fixed inset-0 z-[70]" onKeyDown={(event) => { onKeyDown(event); onArrow(event); }}>
      {/* The dimmed page: inert to the pointer while the tutorial is open (modal behaviour). */}
      <div className="absolute inset-0 bg-neutral-950/40" aria-hidden="true" onClick={() => finish('paused')} />
      {box ? (
        <div
          aria-hidden="true"
          data-testid="guided-tour-highlight"
          className="pointer-events-none fixed rounded-md outline outline-2 outline-offset-2 outline-brand-600 motion-safe:transition-all"
          style={{ top: box.top, left: box.left, width: box.width, height: box.height, boxShadow: '0 0 0 4px rgb(255 255 255 / 0.6)' }}
        />
      ) : null}
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        data-ws-theme={theme}
        className="fixed w-[min(22rem,calc(100vw-1.5rem))] max-h-[calc(100dvh-1.5rem)] overflow-y-auto rounded-lg border border-neutral-200 bg-white p-4 text-neutral-900 shadow-xl"
        style={position ? { top: position.top, left: position.left } : { top: '50%', left: '50%', transform: 'translate(-50%, -50%)' }}
      >
        <p className="text-xs font-medium text-neutral-600">{t('stepOf', { current: index + 1, total })}</p>
        <h2 id={headingId} data-tour-heading="" tabIndex={-1} className="mt-1 text-base font-semibold focus:outline-none">{copy(`${tutorial.id}.title`)}</h2>
        <Progress className="mt-2" value={((index + 1) / total) * 100} aria-label={t('stepOf', { current: index + 1, total })} />
        <p className="mt-3 text-sm" aria-live="polite">{copy(`${tutorial.id}.s${index + 1}`)}</p>
        {!searching && step.target && !target ? <p className="mt-2 text-xs text-neutral-600">{t('tour.missingTarget')}</p> : null}
        {index === 0 ? <p className="mt-2 text-xs text-neutral-600">{t('tour.readOnly')}</p> : null}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="outline" disabled={index === 0} onClick={() => go(index - 1)}>{t('back')}</Button>
          <Button type="button" size="sm" onClick={() => (last ? finish('completed') : go(index + 1))}>{last ? t('done') : t('next')}</Button>
          <Button type="button" size="sm" variant="ghost" className="ms-auto" onClick={() => finish('dismissed')}>{t('skip')}</Button>
        </div>
        <button type="button" onClick={() => finish('paused')} className="absolute end-2 top-2 inline-flex h-8 w-8 items-center justify-center rounded-full text-neutral-600 hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-brand-600" aria-label={t('close')}>
          <span aria-hidden="true">×</span>
        </button>
      </div>
    </div>,
    document.body,
  );
}
