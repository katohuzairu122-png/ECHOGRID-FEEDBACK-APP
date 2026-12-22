'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui';
import { useGuidance } from './guidance-provider';

interface Box { top: number; left: number; width: number; height: number }

/** First rendered (non-hidden) element for a stable semantic target; the navigation exists twice (sidebar and menu sheet), so visibility decides. */
export function findTutorialTarget(target: string, root: ParentNode = document): HTMLElement | null {
  const candidates = Array.from(root.querySelectorAll<HTMLElement>('[data-tutorial-target]')).filter((el) => el.dataset.tutorialTarget === target);
  return candidates.find((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }) ?? null;
}

const CARD_WIDTH = 320;
const GAP = 12;
const EDGE = 8;

/** Places the card below the target, or above when there is no room, and clamps it to the viewport; null target means centred. */
export function placeCard(target: Box | null, viewport: { width: number; height: number }, cardHeight: number): { top: number; left: number } {
  const width = Math.min(CARD_WIDTH, viewport.width - EDGE * 2);
  if (!target) return { top: Math.max(EDGE, (viewport.height - cardHeight) / 2), left: Math.max(EDGE, (viewport.width - width) / 2) };
  const below = target.top + target.height + GAP;
  const top = below + cardHeight + EDGE <= viewport.height ? below : Math.max(EDGE, target.top - GAP - cardHeight);
  const left = Math.min(Math.max(EDGE, target.left + target.width / 2 - width / 2), viewport.width - width - EDGE);
  return { top, left };
}

/**
 * UGS-01E: the single tutorial overlay. It highlights the real element, never clicks or submits anything for the user, falls back to a centred
 * card when the target is not on screen, keeps focus inside the card, closes on Escape and restores focus to where it came from.
 */
export function TutorialOverlay() {
  const g = useGuidance();
  const t = useTranslations('guidance');
  const pathname = usePathname();
  const cardRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const active = g?.active;
  const step = active?.steps[active.index];

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    return () => previous?.focus?.();
  }, [active?.tutorial.id]);

  useEffect(() => { cardRef.current?.focus(); }, [active?.tutorial.id, active?.index]);

  useLayoutEffect(() => {
    if (!step) return;
    const measure = () => {
      const el = findTutorialTarget(step.target);
      if (!el) { setBox(null); return; }
      const r = el.getBoundingClientRect();
      setBox({ top: r.top, left: r.left, width: r.width, height: r.height });
    };
    const el = findTutorialTarget(step.target);
    el?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => { window.removeEventListener('resize', measure); window.removeEventListener('scroll', measure, true); };
  }, [step, pathname]);

  useLayoutEffect(() => {
    setPos(placeCard(box, { width: window.innerWidth, height: window.innerHeight }, cardRef.current?.offsetHeight ?? 220));
  }, [box, active?.index]);

  if (!g || !active || !step) return null;
  const { tutorial, steps, index } = active;
  const last = index === steps.length - 1;
  const onRoute = !step.route || pathname === step.route || pathname.startsWith(`${step.route}/`);
  const base = `tutorials.${tutorial.id}`;

  return (
    <>
      {box ? (
        <div aria-hidden="true" data-tutorial-highlight="" className="pointer-events-none fixed z-[70] rounded-md border-2 border-brand-600 shadow-[0_0_0_4px_rgba(0,0,0,0.25)]"
          style={{ top: box.top - 4, left: box.left - 4, width: box.width + 8, height: box.height + 8 }} />
      ) : null}
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="false"
        aria-labelledby="tutorial-title"
        tabIndex={-1}
        data-testid="tutorial-card"
        onKeyDown={(event) => { if (event.key === 'Escape') g.dismiss(); }}
        className="fixed z-[71] flex w-[min(20rem,calc(100vw-1rem))] flex-col gap-2 rounded-lg border border-neutral-200 bg-white p-4 text-neutral-900 shadow-lg focus-visible:outline-2 focus-visible:outline-brand-600"
        style={{ top: pos.top, left: pos.left }}
      >
        <p className="text-xs text-neutral-600" aria-live="polite">{t('overlay.progress', { current: index + 1, total: steps.length })} · {t(`${base}.title`)}</p>
        <h2 id="tutorial-title" className="text-base font-semibold">{t(`${base}.steps.${step.id}.title`)}</h2>
        <p className="text-sm text-neutral-700">{t(`${base}.steps.${step.id}.body`)}</p>
        {!box && onRoute ? <p className="text-xs text-neutral-600">{t('overlay.targetMissing')}</p> : null}
        {!onRoute && step.route ? (
          <Link className="text-sm font-medium text-brand-700 underline" href={step.route}>{t('overlay.goToPage')}</Link>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <Button type="button" variant="ghost" size="sm" onClick={g.dismiss}>{t('overlay.skip')}</Button>
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" disabled={index === 0} onClick={() => g.go(index - 1)}>{t('overlay.previous')}</Button>
            <Button type="button" size="sm" onClick={() => (last ? g.finish() : g.go(index + 1))}>{last ? t('overlay.finish') : t('overlay.next')}</Button>
          </div>
        </div>
        <Button type="button" variant="ghost" size="sm" className="self-end" onClick={g.dismiss} aria-label={t('overlay.close')}>{t('overlay.close')}</Button>
      </div>
    </>
  );
}
