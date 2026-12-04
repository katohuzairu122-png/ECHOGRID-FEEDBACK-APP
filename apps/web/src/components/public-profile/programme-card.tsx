import { useTranslations } from 'next-intl';
import type { PublicProgramme } from '@/lib/public-business-profile';
import styles from './profile.module.css';

const FALLBACK_LOOK = { backgroundColor: '#064e3b', textColor: '#ffffff', accentColor: '#fbbf24', programmeName: '', termsText: '' };

/**
 * A published loyalty programme as a card. It shows the programme's public terms and, when the business has published a card design, its look
 * (colours and marketing text only). It never carries a balance, progress, account or QR: a visitor's progress exists only after they join.
 */
export function PublicProgrammeCard({ programme, businessName }: { programme: PublicProgramme; businessName: string }) {
  const t = useTranslations('landing.lp.profilePage.programme');
  const look = programme.look ?? { ...FALLBACK_LOOK, stampIcon: 'star', progressStyle: 'stamps_grid' };
  const { view } = programme;
  const reward = (id: string) => programme.rewardNames[id] ?? t('aReward');
  const title = look.programmeName || businessName;

  let line: string;
  let dots = 0;
  switch (view.kind) {
    case 'stamps':
      line = t('stamps', { threshold: view.threshold, reward: reward(view.rewardId) });
      dots = Math.min(view.threshold, 12);
      break;
    case 'points':
      line = t('points');
      break;
    case 'milestones':
      line = t('milestones', { count: view.ladder.length });
      break;
    case 'streak':
      line = t(view.period === 'day' ? 'streakDay' : 'streakWeek', { required: view.required, reward: reward(view.rewardId) });
      break;
    case 'missions':
      line = t('missions', { count: view.missions.length });
      break;
    case 'offpeak':
      line = t('offpeak');
      break;
  }

  return (
    <article
      className={`${styles.lift} relative overflow-hidden rounded-2xl p-6 shadow-md`}
      style={{ backgroundColor: look.backgroundColor, color: look.textColor }}
      data-testid="profile-programme-card"
    >
      <span aria-hidden="true" className="pointer-events-none absolute -end-8 -top-8 h-32 w-32 rounded-full opacity-25" style={{ backgroundColor: look.accentColor }} />
      <h3 dir="auto" className="relative text-xl font-semibold">{title}</h3>
      <p dir="auto" className="relative mt-2 text-sm opacity-90">{line}</p>
      {dots > 0 ? (
        <div className="relative mt-4 flex flex-wrap gap-2" aria-hidden="true">
          {Array.from({ length: dots }, (_, i) => (
            <span key={i} className={`${styles.stamp} h-6 w-6 rounded-full border-2`} style={{ borderColor: look.accentColor, ['--s' as string]: i }} />
          ))}
        </div>
      ) : null}
      {look.termsText ? <p dir="auto" className="relative mt-4 text-xs opacity-80">{look.termsText}</p> : null}
      <p className="relative mt-4 text-xs font-medium" style={{ color: look.accentColor }}>{t('afterJoin')}</p>
    </article>
  );
}
