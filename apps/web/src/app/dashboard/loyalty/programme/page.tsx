import { getMyAccess } from '@/lib/permissions';
import { RedemptionScheduleForm } from '@/components/loyalty-programmes/redemption-schedule-form';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { BranchDto, LoyaltyRewardDto, ProgrammeRedemptionScheduleView, RedemptionScheduleScope } from '@echo-grid-feedback/shared-types';
import { isProgramAvailable, type LoyaltyProgramType } from '@echo-grid-feedback/shared-types';
import { getActiveBusiness } from '@/lib/business';
import { programmeGate } from '@/lib/workspace-guard';
import { apiFetch, ApiError } from '@/lib/api-client';
import type { ProgrammeTemplateDto } from '@/lib/programme-templates';
import { TemplateStarter } from '@/components/loyalty-programmes/template-starter';
import { eligiblePrizeRewards, type ProgrammeHistoryDto, type ProgrammesOverviewDto } from '@/lib/loyalty-programmes';
import { LoyaltySubnav } from '../loyalty-subnav';
import { ProgrammeCards } from '@/components/loyalty-programmes/programme-cards';
import { ProgrammeForm } from '@/components/loyalty-programmes/programme-form';
import { ActiveProgrammePanel, OtherProgrammesPanel, ProgrammeHistoryPanel } from '@/components/loyalty-programmes/programme-panels';
import { TransitionHistory } from '@/components/loyalty-programmes/transition-flow';
import { loadTransitionState } from '@/lib/loyalty-transition-state';
import { loadBusinessActivationGuide } from '../business-activation-guide';

/**
 * Loyalty > Programme (LOYALTY-PROGRAMME-COMPLETION Groups 03 and 04). The same screen serves the registration step (`?setup=1`, with a
 * "Configure later" exit) and ongoing management: the business's primary programme, the eight programme cards, one configuration form per type,
 * programme switching with an explicit confirmation, and the configuration history. A cashier has no route here.
 */
export default async function LoyaltyProgrammePage({ searchParams }: { searchParams: Promise<{ type?: string; edit?: string; setup?: string; scheduleBranch?: string }> }) {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const blocked = await programmeGate();
  if (blocked) return blocked;

  const { type: typeParam, edit, setup, scheduleBranch } = await searchParams;
  const [overview, rewards, templates, t, starterT] = await Promise.all([
    apiFetch<ProgrammesOverviewDto>('/loyalty/programmes', { businessId: business.id }),
    apiFetch<LoyaltyRewardDto[]>('/loyalty/rewards', { businessId: business.id }),
    apiFetch<ProgrammeTemplateDto[]>('/loyalty/programme-templates', { businessId: business.id }),
    getTranslations('loyalty.programmes'), getTranslations('loyalty.starter'),
  ]);
  const active = overview.programmes.find((p) => p.status === 'active');
  const editing = edit ? overview.programmes.find((p) => p.id === edit && p.status !== 'retired' && p.status !== 'inactive') : undefined;
  const formType: LoyaltyProgramType | undefined = editing?.type ?? (typeParam && isProgramAvailable(typeParam) ? typeParam : undefined);
  const isSetup = setup === '1';
  const scope: RedemptionScheduleScope = /^[0-9a-f-]{36}$/i.test(scheduleBranch ?? '') ? { branchId: scheduleBranch } : {};
  // Each read depends on the selected programme, not the other reads. No write or transition authorization changes.
  const [history, transitionState, redemptionSchedule, activationGuide] = await Promise.all([
    active ? apiFetch<ProgrammeHistoryDto>(`/loyalty/programmes/${active.id}/history`, { businessId: business.id }) : undefined,
    isSetup ? { enabled: false as const } : loadTransitionState(business.id),
    active && !isSetup
      ? apiFetch<ProgrammeRedemptionScheduleView>(`/loyalty/programmes/${active.id}/redemption-schedule${scope.branchId ? `?branchId=${encodeURIComponent(scope.branchId)}` : ''}`, { businessId: business.id })
          .catch((error) => {
            if (error instanceof ApiError && [403, 404].includes(error.status)) return undefined;
            throw error;
          })
      : undefined,
    isSetup ? null : loadBusinessActivationGuide(business),
  ]);
  const [scheduleAccess, redemptionLocale, redemptionBranches] = redemptionSchedule
    ? await Promise.all([getMyAccess(), getTranslations('loyalty.redemptionSchedule'), apiFetch<BranchDto[]>('/branches', { businessId: business.id }).catch(() => [])])
    : [undefined, undefined, [] as BranchDto[]] as const;

  return (
    <div className="flex flex-col gap-6">
      <header>
        <p data-business-eyebrow="" className="text-sm text-neutral-500">{business.name}</p>
        <h1 className="text-2xl font-semibold text-neutral-900">{isSetup ? t('setup.title') : t('title')}</h1>
        <p className="text-sm text-neutral-600">{isSetup ? t('setup.intro') : t('subtitle')}</p>
      </header>

      {isSetup ? null : <LoyaltySubnav />}
      {activationGuide}

      <ActiveProgrammePanel active={active} />
      {active && redemptionSchedule && scheduleAccess?.permissions.has('rewards:manage') ? <RedemptionScheduleForm programmeId={active.id} initial={redemptionSchedule} initialScope={scope}
        branches={redemptionBranches.map((b) => ({ id: b.id, name: b.name }))}
        rewards={rewards.map((r) => ({ id: r.id, name: r.name }))} /> : null}
      {redemptionLocale && redemptionSchedule?.schedule.mode === 'scheduled' && scheduleAccess?.permissions.has('network:post') ? (
        <Link href="/dashboard/community/posts" className="self-start text-sm font-medium underline">{redemptionLocale('announce')}</Link>
      ) : null}

      <section aria-labelledby="choose-title" className="flex flex-col gap-3">
        <h2 id="choose-title" className="font-semibold">{active ? t('switch.title') : t('choose.title')}</h2>
        <p className="text-sm text-neutral-600">{active ? t('switch.body') : t('choose.body')}</p>
        <ProgrammeCards registry={overview.registry} activeType={active?.type} setup={isSetup} />
      </section>

      {formType || isSetup || active ? null : (
        <section aria-labelledby="starter-entry-title" className="flex flex-col gap-2 rounded-lg border p-4" data-testid="starter-entry">
          <h2 id="starter-entry-title" className="font-semibold">{starterT('title')}</h2>
          <p className="text-sm text-neutral-600">{starterT('entry.body')}</p>
          <Link href="/dashboard/loyalty/starter" className="self-start text-sm font-medium underline">{starterT('entry.cta')}</Link>
        </section>
      )}

      {formType ? null : <TemplateStarter templates={templates} rewards={eligiblePrizeRewards(rewards, 'LP-01').map((r) => ({ id: r.id, name: r.name }))} />}

      {formType ? (
        <section id="configure" aria-label={t('configure.title')} className="rounded-xl border bg-white p-5">
          <ProgrammeForm
            key={`${formType}:${editing?.id ?? 'new'}`}
            type={formType}
            programmeId={editing?.id}
            config={editing?.config ?? {}}
            rewards={eligiblePrizeRewards(rewards, formType).map((r) => ({ id: r.id, name: r.name }))}
            currency={business.defaultCurrency}
            setup={isSetup}
            replaces={active && active.id !== editing?.id ? t(`types.${active.type}.name`) : undefined}
          />
        </section>
      ) : null}

      <OtherProgrammesPanel programmes={overview.programmes} {...(transitionState.enabled && active ? { transition: { mfa: transitionState.mfa, currentLabel: t(`types.${active.type}.name`) } } : {})} />
      {transitionState.enabled ? <TransitionHistory rows={transitionState.history.map((h) => {
        const programme = overview.programmes.find((p) => p.id === h.programmeId);
        return { id: h.id, at: h.at, programmeLabel: programme ? t(`types.${programme.type}.name`) : '', impactDigest: h.impactDigest, outstandingPoints: h.outstandingPoints, availableEntitlements: h.availableEntitlements };
      })} /> : null}
      {history ? <ProgrammeHistoryPanel history={history} /> : null}

      {isSetup ? (
        <p className="text-sm">
          <Link className="font-medium text-brand-700 hover:underline" href="/dashboard">{t('setup.later')}</Link>
          <span className="text-neutral-500"> — {t('setup.laterNote')}</span>
        </p>
      ) : null}
    </div>
  );
}

