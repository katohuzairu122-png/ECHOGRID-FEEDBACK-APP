'use client';

import { useEffect, useRef, useState } from 'react';
import QRCode from 'react-qr-code';
import { useTranslations } from 'next-intl';
import { APP_URL } from '@/lib/app-url';
import { LandingIcon } from './landing-icon';
import styles from './live-demo.module.css';

const STEPS = [0, 1, 2, 3, 4] as const;
const STEP_MS = 2600;

/**
 * LP-VISUAL-02: auto-playing, looping walk-through (card -> scan -> identified -> purchase recorded by the business -> progress).
 * Synthetic and static: no API, session or customer data. Identification is shown as separate from the purchase (CASH-02).
 * Accessibility: a Pause/Play control (WCAG 2.2.2), runs only while on screen, starts paused under prefers-reduced-motion
 * (the visitor can still step through manually), and every step is also available as plain text in the list.
 */
export function LiveDemo() {
  const t = useTranslations('landing.lp.live');
  const [step, setStep] = useState<number>(0);
  const [playing, setPlaying] = useState(true);
  const [visible, setVisible] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setPlaying(false);
      setStep(4);
    }
  }, []);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver((e) => setVisible(e.some((x) => x.isIntersecting)), {
      threshold: 0.25,
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!playing || !visible) return;
    const id = window.setInterval(() => setStep((s) => (s + 1) % STEPS.length), STEP_MS);
    return () => window.clearInterval(id);
  }, [playing, visible]);

  const stamps = step >= 4 ? 6 : 5;
  return (
    <div ref={root} className={styles.demo} data-step={step} data-testid="live-demo">
      <ol className={styles.steps}>
        {STEPS.map((i) => (
          <li key={i} className={i === step ? styles.on : i < step ? styles.done : ''}>
            <button
              type="button"
              onClick={() => {
                setStep(i);
                setPlaying(false);
              }}
              aria-current={i === step ? 'step' : undefined}
            >
              <span className={styles.num}>{i + 1}</span>
              <span>
                <strong>{t(`s${i}t`)}</strong>
                <small>{t(`s${i}b`)}</small>
              </span>
            </button>
            {i === step && playing && visible && (
              <i
                className={styles.timer}
                style={{ animationDuration: `${STEP_MS}ms` }}
                aria-hidden="true"
              />
            )}
          </li>
        ))}
      </ol>
      <div className={styles.stageWrap}>
        <div className={styles.stage} role="img" aria-label={`${t(`s${step}t`)} — ${t('demo')}`}>
          <div className={styles.phone}>
            <div className={styles.card}>
              <LandingIcon name="star" />
              <strong>{t('card')}</strong>
              <div className={styles.stampRow} key={stamps}>
                {Array.from({ length: 8 }, (_, i) => (
                  <span
                    key={i}
                    className={
                      i < stamps ? (i === 5 ? styles.stampNew : styles.stampOn) : styles.stampOff
                    }
                  />
                ))}
              </div>
              <small dir="ltr">
                {stamps} / 8 · {t('stamps')}
              </small>
            </div>
            <div className={styles.miniQr}>
              <QRCode value={APP_URL} size={64} level="M" />
            </div>
          </div>
          <div className={styles.beam} aria-hidden="true" />
          <div className={styles.terminal}>
            <b>
              <LandingIcon name="qr" /> {t('scan')}
            </b>
            <div className={styles.viewfinder}>
              <span className={styles.scanline} />
            </div>
            <p className={styles.badgeId}>
              <LandingIcon name="check" /> {t('identified')}
            </p>
            <p className={styles.badgePurchase}>
              <LandingIcon name="bag" /> {t('recorded')}
            </p>
          </div>
          <span className={styles.plus} aria-hidden="true">
            {t('plusOne')}
          </span>
        </div>
        <div className={styles.controls}>
          <button
            type="button"
            className={styles.playBtn}
            onClick={() => setPlaying((p) => !p)}
            aria-pressed={playing}
          >
            {playing ? t('pause') : t('play')}
          </button>
          <span aria-live="off">
            {t('step')} {step + 1} {t('of')} {STEPS.length}
          </span>
        </div>
        <p className={styles.note}>{t('demo')}</p>
      </div>
    </div>
  );
}
