import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { SectionCard } from '@/components/network/section-card';
import { StepCard } from '@/components/network/step-card';
import type { Overview } from './commercial-overview';

export type ReadinessStatus = 'done' | 'action' | 'waiting' | 'blocked';
export type ReadinessStep = {
  key: 'terms' | 'verification' | 'profile' | 'acceptance' | 'enrollment' | 'plan';
  status: ReadinessStatus;
  /** Message key under b2b.readiness.<key>.<detail>. */
  detail: string;
  href?: string;
  optional?: boolean;
};

const IN_REVIEW = new Set(['pending', 'under_review']);

/**
 * B2B-ACTIVATION-01 (01D/01H): the participation prerequisites in order, each with its exact state, who acts next and
 * where to go. Pure so it can be tested; it reads only the overview the API already returns and never infers a pass.
 */
export function readinessSteps(data: Overview, canManage: boolean): ReadinessStep[] {
  const terms = data.terms ?? { active: false, version: null, acceptedCurrent: false, awaitingEnrollment: false };
  const verified = data.verification === 'verified';
  const enrolled = data.participation === 'active';
  const steps: ReadinessStep[] = [
    terms.active
      ? { key: 'terms', status: 'done', detail: 'published' }
      : { key: 'terms', status: 'waiting', detail: 'notPublished' },
    verified
      ? { key: 'verification', status: 'done', detail: 'verified' }
      : IN_REVIEW.has(data.verification)
        ? { key: 'verification', status: 'waiting', detail: 'inReview', href: '/dashboard/profile/verification' }
        : { key: 'verification', status: 'action', detail: data.verification === 'unverified' ? 'start' : 'resolve', href: '/dashboard/profile/verification' },
    data.profilePublished
      ? { key: 'profile', status: 'done', detail: 'published' }
      : { key: 'profile', status: 'action', detail: 'publish', href: '/dashboard/profile/public' },
  ];
  if (enrolled || terms.acceptedCurrent || terms.awaitingEnrollment) {
    steps.push({ key: 'acceptance', status: 'done', detail: 'accepted' });
  } else if (!terms.active) {
    steps.push({ key: 'acceptance', status: 'blocked', detail: 'waitingForTerms' });
  } else {
    steps.push(canManage
      ? { key: 'acceptance', status: 'action', detail: 'accept', href: '#participation-title' }
      : { key: 'acceptance', status: 'action', detail: 'askManager' });
  }
  if (enrolled) steps.push({ key: 'enrollment', status: 'done', detail: 'active' });
  else if (data.participation === 'suspended') steps.push({ key: 'enrollment', status: 'blocked', detail: 'suspended' });
  else if (data.participation === 'withdrawn') steps.push({ key: 'enrollment', status: 'blocked', detail: 'withdrawn' });
  else if (terms.awaitingEnrollment && verified) steps.push({ key: 'enrollment', status: 'waiting', detail: 'inReview' });
  else steps.push({ key: 'enrollment', status: 'blocked', detail: 'afterPrerequisites' });
  steps.push(data.fullCommercialAccess
    ? { key: 'plan', status: 'done', detail: 'included', optional: true }
    : { key: 'plan', status: 'action', detail: 'upgrade', href: '/dashboard/billing', optional: true });
  return steps;
}

/** The step to emphasise: the first required step the person can act on, otherwise the first required step still waiting on someone else. */
export function currentStepKey(steps: ReadinessStep[]): ReadinessStep['key'] | null {
  const required = steps.filter((step) => !step.optional && step.status !== 'done');
  return (required.find((step) => step.status === 'action') ?? required.find((step) => step.status === 'waiting') ?? null)?.key ?? null;
}

export async function ParticipationReadiness({ data, canManage }: { data: Overview; canManage: boolean }) {
  const t = await getTranslations('b2b.readiness');
  const steps = readinessSteps(data, canManage);
  const required = steps.filter((step) => !step.optional);
  const done = required.filter((step) => step.status === 'done').length;
  const current = currentStepKey(steps);
  return (
    <SectionCard id="participation-readiness" headingId="participation-readiness-title" title={t('title')} description={t('description')}>
      <div
        role="progressbar"
        aria-label={t('title')}
        aria-valuemin={0}
        aria-valuemax={required.length}
        aria-valuenow={done}
        className="mb-4 h-2 w-full overflow-hidden rounded-full bg-neutral-100"
      >
        <div className="h-full rounded-full bg-brand-500 transition-[width]" style={{ width: `${(done / required.length) * 100}%` }} />
      </div>
      <ol className="grid gap-3">
        {steps.map((step, index) => (
          <StepCard
            key={step.key}
            index={index + 1}
            status={step.status}
            statusLabel={t(`status.${step.status}`)}
            title={t(`${step.key}.title`)}
            note={step.optional ? t('optional') : undefined}
            detail={t(`${step.key}.${step.detail}`)}
            current={step.key === current}
            action={step.href && step.status !== 'done' ? <Link href={step.href} className="underline underline-offset-4">{t(`${step.key}.cta`)}</Link> : undefined}
          />
        ))}
      </ol>
    </SectionCard>
  );
}
