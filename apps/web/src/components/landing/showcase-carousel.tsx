'use client';

import { useRef } from 'react';
import Link from 'next/link';
import styles from './landing-lp.module.css';

export interface ShowcaseBusiness {
  /** Opaque public profile handle: unique per business, so it (not the name, which two businesses may share) is the list key. */
  handle?: string;
  name: string;
  category: { key: string; name: string } | null;
}

/** LP-03: horizontally scrolling business cards with previous/next controls. Names and categories only (public directory); a card with a handle opens its public profile page (/b/:handle). */
export function ShowcaseCarousel({
  businesses,
  labels,
}: {
  businesses: ShowcaseBusiness[];
  labels: { region: string; previous: string; next: string; view: string };
}) {
  const track = useRef<HTMLUListElement>(null);
  const scrollBy = (dir: 1 | -1) => {
    const el = track.current;
    if (!el) return;
    const rtl = getComputedStyle(el).direction === 'rtl';
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollBy({ left: dir * (rtl ? -1 : 1) * Math.max(240, el.clientWidth * 0.8), behavior: reduce ? 'auto' : 'smooth' });
  };
  return (
    <div className={styles.carouselWrap} role="region" aria-roledescription="carousel" aria-label={labels.region}>
      <ul ref={track} className={styles.track} style={{ listStyle: 'none', margin: 0 }} tabIndex={0}>
        {businesses.map((b, index) => (
          <li key={b.handle ?? `${b.name}-${index}`} className={styles.card}>
            <span className={styles.initial} aria-hidden="true">
              {Array.from(b.name.trim())[0]?.toUpperCase() ?? '•'}
            </span>
            <h3 dir="auto">{b.name}</h3>
            {b.category && <span className={styles.tag}>{b.category.name}</span>}
            <Link href={b.handle ? `/b/${encodeURIComponent(b.handle)}` : `/loyalty/join?q=${encodeURIComponent(b.name)}`} aria-label={`${labels.view}: ${b.name}`}>
              {labels.view}
            </Link>
          </li>
        ))}
      </ul>
      <div className={styles.navRow}>
        <button type="button" className={styles.navBtn} aria-label={labels.previous} onClick={() => scrollBy(-1)}>
          ‹
        </button>
        <button type="button" className={styles.navBtn} aria-label={labels.next} onClick={() => scrollBy(1)}>
          ›
        </button>
      </div>
    </div>
  );
}
