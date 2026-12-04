import Link from 'next/link';
import Image from 'next/image';
import QRCode from 'react-qr-code';
import { getTranslations } from 'next-intl/server';
import { APP_URL } from '@/lib/app-url';
import { LandingIcon } from './landing-icon';
import { ProgrammeDemo } from './programme-demo';
import { Reveal } from './reveal';
import lp from './landing-lp.module.css';
import v from './acquisition-visual.module.css';

const KEYS = [
  'attract',
  'retain',
  'programmes',
  'relationships',
  'rewards',
  'cashier',
  'network',
  'insight',
] as const;
type Key = (typeof KEYS)[number];
type T = Awaited<ReturnType<typeof getTranslations>>;

const photo = (name: string, alt = '') => (
  <Image
    src={`/landing/photo-${name}.webp`}
    alt={alt}
    fill
    sizes="(max-width: 800px) 90vw, 520px"
    className={v.photo}
    unoptimized
  />
);

/** One illustrative scene per feature. All data is synthetic and static; nothing here reads a session, an API or a partner list. */
function Scene({ k, t }: { k: Key; t: T }) {
  const x = (name: string) => t(`visual.${name}`);
  switch (k) {
    case 'attract':
      return (
        <div className={v.scene}>
          {photo('cafe')}
          <span className={v.pin} aria-hidden="true" />
          <div className={`${v.glass} ${v.floatA}`}>
            <b>{x('nearby')}</b>
            {(['cafe', 'salon', 'gym'] as const).map((n, i) => (
              <div key={n} className={v.row}>
                <span className={v.avatar}>{x(n).charAt(0)}</span>
                <span>{x(n)}</span>
                <em>{x('join')}</em>
                <i
                  style={{ animationDelay: `${i * 160}ms` }}
                  className={v.slideIn}
                  aria-hidden="true"
                />
              </div>
            ))}
          </div>
        </div>
      );
    case 'retain':
      return (
        <div className={v.scene}>
          {photo('retail')}
          <div className={v.cards} aria-hidden="true">
            {[0, 1, 2].map((i) => (
              <div key={i} className={`${v.memberCard} ${v[`mc${i}` as 'mc0']}`}>
                <LandingIcon name="star" />
                <span>{x(['cafe', 'salon', 'gym'][i] as 'cafe')}</span>
                <div className={v.meter}>
                  <span
                    className={v.meterFill}
                    style={{ ['--to' as string]: `${[72, 45, 88][i]}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      );
    case 'programmes':
      return (
        <div className={`${v.scene} ${v.sceneSoft}`}>
          <ProgrammeDemo
            copy={{
              points: x('tabPoints'),
              stamps: x('tabStamps'),
              tiers: x('tabTiers'),
              bronze: x('bronze'),
              silver: x('silver'),
              gold: x('gold'),
              progress: x('progress'),
              cafe: x('cafe'),
            }}
          />
        </div>
      );
    case 'relationships':
      return (
        <div className={v.scene}>
          {photo('salon')}
          <div className={`${v.glass} ${v.chat} ${v.floatB}`}>
            <b>
              <LandingIcon name="chat" /> {x('consent')}
            </b>
            <p className={v.bubbleOut}>{x('msgOut')}</p>
            <p className={v.bubbleIn}>{x('msgIn')}</p>
          </div>
        </div>
      );
    case 'rewards':
      return (
        <div className={`${v.scene} ${v.sceneSoft}`}>
          <div className={v.rewardCard}>
            <LandingIcon name="gift" />
            <strong>{x('reward')}</strong>
          </div>
          <ol className={v.stepper}>
            {(['step1', 'step2', 'step3'] as const).map((s, i) => (
              <li key={s} style={{ animationDelay: `${i * 1.4}s` }}>
                <span>{i + 1}</span>
                {x(s)}
              </li>
            ))}
          </ol>
        </div>
      );
    case 'cashier':
      return (
        <div className={v.scene}>
          {photo('counter')}
          <div className={`${v.glass} ${v.terminal} ${v.floatA}`}>
            <b>
              <LandingIcon name="qr" /> {x('scan')}
            </b>
            <div className={v.qrBox} aria-hidden="true">
              <QRCode value={APP_URL} size={72} level="M" />
              <span className={v.scanLine} />
            </div>
            <p className={v.ok}>
              <LandingIcon name="check" /> {x('identified')}
            </p>
            <small>{x('noPurchase')}</small>
          </div>
        </div>
      );
    case 'network':
      return (
        <div className={`${v.scene} ${v.sceneSoft}`}>
          <svg viewBox="0 0 400 300" className={v.net} aria-hidden="true">
            {[
              [70, 60],
              [330, 60],
              [60, 230],
              [340, 230],
            ].map(([cx, cy], i) => (
              <line key={i} x1="200" y1="150" x2={cx} y2={cy} className={v.link} />
            ))}
          </svg>
          <span className={v.hub}>{x('you')}</span>
          {(['cafe', 'retail', 'fitness', 'salon'] as const).map((p, i) => (
            <span key={p} className={`${v.node} ${v[`n${i}` as 'n0']}`}>
              <Image src={`/landing/photo-${p}.webp`} alt="" width={64} height={64} unoptimized />
              <em>{`${x('netA')} ${'ABCD'[i]}`}</em>
            </span>
          ))}
          <small className={v.netNote}>{x('netNote')}</small>
        </div>
      );
    case 'insight':
      return (
        <div className={`${v.scene} ${v.sceneSoft}`}>
          <div className={v.dash}>
            <div className={v.kpis}>
              {(['visits', 'returning', 'members'] as const).map((n, i) => (
                <div key={n}>
                  <small>{x(n)}</small>
                  <strong>{['1,248', '64%', '312'][i]}</strong>
                </div>
              ))}
            </div>
            <div className={v.bars} aria-hidden="true">
              {[38, 52, 44, 70, 62, 88, 76].map((h, i) => (
                <span
                  key={i}
                  style={{ ['--h' as string]: `${h}%`, animationDelay: `${i * 80}ms` }}
                />
              ))}
            </div>
          </div>
        </div>
      );
  }
}

/**
 * LP-09 / LP-VISUAL-01: business acquisition section as alternating visual feature rows (each with its own illustrative scene)
 * rather than a grid of identical text cards. No pricing, plan or payment requirement for general features (COM-ACQ-01); every
 * call to action goes to an EXISTING route; deferred features are shown only as labelled illustrations.
 */
export async function BusinessAcquisition() {
  const t = await getTranslations('landing.lp.acquisition');
  return (
    <section
      id="for-businesses"
      className={`${lp.lp} ${lp.section} ${lp.surface}`}
      aria-labelledby="lp-acq-title"
      data-testid="business-acquisition"
    >
      <div className={lp.heading}>
        <h2 id="lp-acq-title">{t('title')}</h2>
        <p>{t('subtitle')}</p>
      </div>
      <ul className={v.rows}>
        {KEYS.map((key, i) => (
          <li
            key={key}
            className={`${v.feature} ${i % 2 ? v.flip : ''}`}
            data-testid={`acq-${key}`}
          >
            <Reveal className={v.copy}>
              <span className={v.kicker}>{String(i + 1).padStart(2, '0')}</span>
              <h3>{t(`items.${key}.title`)}</h3>
              <p>{t(`items.${key}.body`)}</p>
            </Reveal>
            <Reveal className={v.visual}>
              <figure aria-label={`${t(`items.${key}.title`)} — ${t('visual.demo')}`}>
                <Scene k={key} t={t} />
                <figcaption>{t('visual.demo')}</figcaption>
              </figure>
            </Reveal>
          </li>
        ))}
      </ul>
      <div className={v.actions}>
        <Link href="/signup?role=business" className={`${lp.btn} ${lp.btnPrimary}`}>
          {t('register')}
        </Link>
        <Link href="/login?role=business" className={`${lp.btn} ${lp.btnGhost}`}>
          {t('login')}
        </Link>
      </div>
      <p className={lp.demoNote}>{t('note')}</p>
    </section>
  );
}
