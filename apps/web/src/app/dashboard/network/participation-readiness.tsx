import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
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

const BADGE: Record<ReadinessStatus, string> = {
  done: 'border-green-300 text-green-800 dark:text-green-200',
  action: 'border-blue-300 text-blue-800 dark:text-blue-200',
  waiting: 'border-amber-300 text-amber-900 dark:text-amber-200',
  blocked: 'border-neutral-300 text-neutral-700 dark:text-neutral-300',
};

export async function ParticipationReadiness({ data, canManage }: { data: Overview; canManage: boolean }) {
  const t = await getTranslations('b2b.readiness');
  const steps = readinessSteps(data, canManage);
  return (
    <section id="participation-readiness" aria-labelledby="participation-readiness-title" className="rounded-xl border p-5">
      <h2 id="participation-readiness-title" className="text-xl font-semibold">{t('title')}</h2>
      <p className="mt-2 text-neutral-600 dark:text-neutral-300">{t('description')}</p>
      <ol className="mt-4 grid gap-3">
        {steps.map((step, index) => (
          <li key={step.key} className="grid gap-1 rounded-lg border p-3 sm:grid-cols-[2rem_1fr_auto] sm:items-start">
            <span aria-hidden="true" className="font-semibold">{index + 1}</span>
            <div>
              <h3 className="font-medium">
                {t(`${step.key}.title`)}
                {step.optional ? <span className="ms-2 text-sm font-normal text-neutral-500">{t('optional')}</span> : null}
              </h3>
              <p className="text-sm">{t(`${step.key}.${step.detail}`)}</p>
              {step.href && step.status !== 'done' && (
                <Link href={step.href} className="mt-1 inline-block text-sm underline">{t(`${step.key}.cta`)}</Link>
              )}
            </div>
            <span className={`w-fit rounded border px-2 py-1 text-xs ${BADGE[step.status]}`}>{t(`status.${step.status}`)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
