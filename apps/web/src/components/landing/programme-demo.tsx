'use client';

import { useState } from 'react';
import styles from './acquisition-visual.module.css';

export interface ProgrammeDemoCopy {
  points: string;
  stamps: string;
  tiers: string;
  bronze: string;
  silver: string;
  gold: string;
  progress: string;
  cafe: string;
}

type Tab = 'points' | 'stamps' | 'tiers';

/** Interactive, illustrative programme configurator preview. No data, no API: it only switches between three static views. */
export function ProgrammeDemo({ copy }: { copy: ProgrammeDemoCopy }) {
  const [tab, setTab] = useState<Tab>('points');
  const tabs: Tab[] = ['points', 'stamps', 'tiers'];
  return (
    <div className={styles.programme}>
      <div role="tablist" aria-label={copy.progress} className={styles.pTabs}>
        {tabs.map((id) => (
          <button
            key={id}
            role="tab"
            type="button"
            id={`prog-tab-${id}`}
            aria-selected={tab === id}
            aria-controls="prog-panel"
            tabIndex={tab === id ? 0 : -1}
            onClick={() => setTab(id)}
            onKeyDown={(e) => {
              const i = tabs.indexOf(tab);
              if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                const next =
                  tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]!;
                setTab(next);
                document.getElementById(`prog-tab-${next}`)?.focus();
              }
            }}
            className={tab === id ? styles.pTabOn : styles.pTab}
          >
            {copy[id]}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id="prog-panel"
        aria-labelledby={`prog-tab-${tab}`}
        className={styles.pPanel}
      >
        <strong>{copy.cafe}</strong>
        {tab === 'points' && (
          <div key="points">
            <div className={styles.meter}>
              <span className={styles.meterFill} style={{ ['--to' as string]: '72%' }} />
            </div>
            <small dir="ltr">180 / 250</small>
          </div>
        )}
        {tab === 'stamps' && (
          <div key="stamps" className={styles.stampRow}>
            {Array.from({ length: 8 }, (_, i) => (
              <span
                key={i}
                className={i < 6 ? styles.stampOn : styles.stampOff}
                style={{ animationDelay: `${i * 70}ms` }}
              />
            ))}
          </div>
        )}
        {tab === 'tiers' && (
          <ol key="tiers" className={styles.tierLadder}>
            {(
              [
                ['bronze', 34],
                ['silver', 62],
                ['gold', 100],
              ] as const
            ).map(([k, w], i) => (
              <li key={k} style={{ ['--w' as string]: `${w}%`, animationDelay: `${i * 90}ms` }}>
                <span>{copy[k]}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
