'use client';

import { useState, type KeyboardEvent } from 'react';
import { useTranslations } from 'next-intl';
import styles from './landing-lp.module.css';

const STEPS = 6;

/** LP-05: interactive customer education (WAI-ARIA tabs). Works without motion; the panel text is always in the DOM for the selected step. */
export function Journey() {
  const t = useTranslations('landing.lp.journey');
  const [active, setActive] = useState(0);
  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
    const next = (key: string) =>
      key === 'ArrowDown' || key === (rtl ? 'ArrowLeft' : 'ArrowRight')
        ? 1
        : key === 'ArrowUp' || key === (rtl ? 'ArrowRight' : 'ArrowLeft')
          ? -1
          : 0;
    const d = next(e.key);
    if (!d) return;
    e.preventDefault();
    const i = (active + d + STEPS) % STEPS;
    setActive(i);
    document.getElementById(`lp-tab-${i}`)?.focus();
  };
  return (
    <div className={styles.journey}>
      <div role="tablist" aria-label={t('title')} aria-orientation="vertical" className={styles.tabs}>
        {Array.from({ length: STEPS }, (_, i) => (
          <button
            key={i}
            id={`lp-tab-${i}`}
            role="tab"
            type="button"
            aria-selected={active === i}
            aria-controls="lp-panel"
            tabIndex={active === i ? 0 : -1}
            className={styles.tab}
            onClick={() => setActive(i)}
            onKeyDown={onKey}
          >
            <span className={styles.num} aria-hidden="true">{i + 1}</span>
            {t(`steps.${i}.title`)}
          </button>
        ))}
      </div>
      <div id="lp-panel" role="tabpanel" aria-labelledby={`lp-tab-${active}`} className={styles.panel} key={active}>
        <h3>{t(`steps.${active}.title`)}</h3>
        <p>{t(`steps.${active}.body`)}</p>
        {t.has(`steps.${active}.caveat`) && <p className={styles.caveat}>{t(`steps.${active}.caveat`)}</p>}
      </div>
    </div>
  );
}
