'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { JoinDisclosureDto, ProgrammeCardView } from '@echo-grid-feedback/shared-types';

type Active = Extract<JoinDisclosureDto, { active: true }>;

/**
 * LEGAL-CENTER-01E: what the customer reviews before ticking the join consent. Factual only: the business, the programme's public terms (the same
 * one-line summaries the public profile uses, so no new wording), any stamp expiry, and the Terms/Privacy versions with links to the exact text.
 * It carries no legal wording of its own and is never a consent control; the existing join checkbox stays the consent.
 */
export function JoinDisclosureCard({ disclosure }: { disclosure: Active }) {
  const t = useTranslations('legal.joinDisclosure');
  const p = useTranslations('landing.lp.profilePage.programme');
  const { programme, terms } = disclosure;
  const reward = (id: string) => programme?.rewardNames[id] ?? p('aReward');
  const line = (view: ProgrammeCardView | null): string | null => {
    if (!view) return null;
    switch (view.kind) {
      case 'stamps': return p('stamps', { threshold: view.threshold, reward: reward(view.rewardId) });
      case 'points': return p('points');
      case 'milestones': return p('milestones', { count: view.ladder.length });
      case 'streak': return p(view.period === 'day' ? 'streakDay' : 'streakWeek', { required: view.required, reward: reward(view.rewardId) });
      case 'missions': return p('missions', { count: view.missions.length });
      case 'offpeak': return p('offpeak');
    }
  };
  const summary = programme ? line(programme.view) : null;
  const isStamps = programme?.view?.kind === 'stamps';
  return (
    <section aria-labelledby="join-disclosure-title" data-testid="join-disclosure" className="flex flex-col gap-2 rounded-md border border-neutral-200 p-3 text-sm">
      <h2 id="join-disclosure-title" className="font-medium">{t('title')}</h2>
      <dl className="flex flex-col gap-1">
        <div className="flex flex-wrap gap-x-2"><dt className="text-neutral-600">{t('business')}</dt><dd dir="auto" className="font-medium">{disclosure.business.name}</dd></div>
        <div className="flex flex-wrap gap-x-2">
          <dt className="text-neutral-600">{t('programme')}</dt>
          <dd dir="auto">{programme ? (summary ?? t('programmeVersion', { version: programme.version })) : t('noProgramme')}</dd>
        </div>
        {programme && isStamps ? (
          <div className="flex flex-wrap gap-x-2">
            <dt className="text-neutral-600">{t('expiry')}</dt>
            <dd>{programme.expiryDays === null ? t('expiryNever') : t('expiryDays', { days: programme.expiryDays })}</dd>
          </div>
        ) : null}
        {terms ? (
          <div className="flex flex-wrap gap-x-2">
            <dt className="text-neutral-600">{t('documents')}</dt>
            <dd className="flex flex-wrap gap-x-3">
              <Link href={`/legal/terms-of-service/versions/${terms.termsVersionId}`} target="_blank" rel="noopener" className="font-medium text-brand-700 underline">{t('termsVersion', { version: terms.termsVersionNo })}</Link>
              <Link href={`/legal/privacy-policy/versions/${terms.privacyVersionId}`} target="_blank" rel="noopener" className="font-medium text-brand-700 underline">{t('privacyVersion', { version: terms.privacyVersionNo })}</Link>
            </dd>
          </div>
        ) : null}
      </dl>
    </section>
  );
}
