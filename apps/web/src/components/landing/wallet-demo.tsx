'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import styles from './landing-lp.module.css';

/** Clearly labelled demonstration data only: no real customer, no API call, no pooled balance (each card is its own programme). */
const DEMO = [
  { id: 'cafe', points: 180, goal: 250, stamps: 6, stampGoal: 8 },
  { id: 'salon', points: 90, goal: 300, stamps: 2, stampGoal: 6 },
  { id: 'gym', points: 400, goal: 400, stamps: 10, stampGoal: 10 },
] as const;
const QR_PATTERN = [1,1,1,0,1,1,1, 1,0,1,1,1,0,1, 1,1,1,0,0,1,1, 0,1,0,1,1,0,0, 1,0,1,1,0,1,1, 1,0,0,1,1,0,1, 1,1,1,0,1,1,1];

export function WalletDemo() {
  const t = useTranslations('landing.lp.wallet');
  const [selected, setSelected] = useState(0);
  const d = DEMO[selected]!;
  const pct = Math.min(100, Math.round((d.points / d.goal) * 100));
  const reward = d.points >= d.goal;
  return (
    <div className={styles.wallet}>
      <div className={styles.stack} role="group" aria-label={t('cards')}>
        {DEMO.map((c, i) => (
          <button key={c.id} type="button" className={styles.memberCard} aria-pressed={selected === i} onClick={() => setSelected(i)}>
            <strong>{t(`demo.${c.id}`)}</strong>
            <span>{t('points', { count: c.points })}</span>
            <span className={styles.tag}>{t('demoBadge')}</span>
          </button>
        ))}
      </div>
      <div className={styles.detail} aria-live="polite">
        <h3>{t(`demo.${d.id}`)}</h3>
        <div>
          <p>{t('progress', { points: d.points, goal: d.goal })}</p>
          <div className={styles.bar} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={t('progressLabel')}>
            <span style={{ width: `${pct}%` }} />
          </div>
        </div>
        <div>
          <p>{t('stamps', { count: d.stamps, goal: d.stampGoal })}</p>
          <div className={styles.stamps} aria-hidden="true">
            {Array.from({ length: d.stampGoal }, (_, i) => (
              <span key={i} className={`${styles.stamp} ${i < d.stamps ? styles.stampOn : ''}`} />
            ))}
          </div>
        </div>
        <p><strong>{reward ? t('rewardReady') : t('rewardNotYet')}</strong></p>
        <div>
          <p>{t('qr')}</p>
          <div className={styles.qr} role="img" aria-label={t('qrLabel')}>
            {QR_PATTERN.map((on, i) => <i key={i} className={on ? '' : styles.off} />)}
          </div>
        </div>
        <p className={styles.demoNote}>{t('separate')}</p>
      </div>
    </div>
  );
}
