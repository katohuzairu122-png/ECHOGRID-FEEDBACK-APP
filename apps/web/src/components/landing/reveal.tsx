'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import styles from './acquisition-visual.module.css';

/**
 * LP-VISUAL-01: scroll-triggered reveal. Content is fully visible on the server and without JavaScript; only after hydration, and only
 * when the visitor has not asked for reduced motion, is it armed (hidden) and then revealed as it enters the viewport.
 */
export function Reveal({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string | undefined;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const rect = el.getBoundingClientRect();
    if (rect.top < window.innerHeight * 0.9) return; // already on screen: never hide it
    el.classList.add(styles.armed!);
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          el.classList.add(styles.in!);
          io.disconnect();
        }
      },
      { threshold: 0.15 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className={`${styles.reveal} ${className}`}>
      {children}
    </div>
  );
}
