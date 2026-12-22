'use client';

import { useActionState, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import QRCode from 'react-qr-code';
import type { BranchDto, LoyaltyProgramType, LoyaltyRewardDto } from '@echo-grid-feedback/shared-types';
import { Button, Input, Label, Select } from '@/components/ui';
import { ActivationDialog } from './activation-dialog';
import { ProgrammeForm } from '@/components/loyalty-programmes/programme-form';
import { eligiblePrizeRewards, type ProgrammesOverviewDto } from '@/lib/loyalty-programmes';
import { programmeAction, type ProgrammeFormState } from '@/lib/actions/loyalty-programmes';
import { createRewardAction, type LoyaltyFormState } from '@/lib/actions/loyalty';
import { getQrCodeAction } from '@/lib/actions/qr-codes';
import { JoinLinkCopy, guidedJoinLink } from './join-link';
import { useOnline } from '@/lib/guidance/use-online';

const initial: ProgrammeFormState = {};
const initialReward: LoyaltyFormState = {};
/** Programme types whose configuration names an earned prize (an existing free-item, discount or voucher reward). */
const PRIZE_FREE: readonly LoyaltyProgramType[] = ['LP-02', 'LP-03', 'LP-06'];
export const needsPrize = (type: LoyaltyProgramType) => !PRIZE_FREE.includes(type);
type StepId = 'programme' | 'earning' | 'rewards' | 'enrollment' | 'activation';
const ORDER: StepId[] = ['programme', 'earning', 'rewards', 'enrollment', 'activation'];

export interface BusinessActivationProps {
  scope: string;
  businessId: string;
  currency: string;
  overview: ProgrammesOverviewDto;
  rewards: LoyaltyRewardDto[];
  branches: BranchDto[];
}

/** The guide's position derived from backend records only; client state adds nothing but the person's current choice. */
export function businessActivationStep(input: { type?: LoyaltyProgramType | undefined; hasDraft: boolean; rewardsDone: boolean; qrReady: boolean }): StepId {
  if (!input.type) return 'programme';
  if (!input.hasDraft) return 'earning';
  if (!input.rewardsDone) return 'rewards';
  if (!input.qrReady) return 'enrollment';
  return 'activation';
}

/**
 * UGS-01B: the business activation guide in one window: programme, earning rules, rewards, join QR code, confirmed activation. Each step's
 * completion is the backend's record (a saved draft, an existing active reward, a branch's active join code, the programme's active status);
 * previously satisfied steps are recognised and skipped. Activation is the existing Owner-only, explicitly confirmed programme action.
 */
export function BusinessActivation({ scope, businessId, currency, overview, rewards, branches }: BusinessActivationProps) {
  const t = useTranslations('loyalty.guidance');
  const g = useTranslations('loyalty.guidance.business');
  const p = useTranslations('loyalty.programmes');
  const rf = useTranslations('loyalty.staff.rewardForm');
  const serve = useTranslations('loyalty.staff.serve');
  const router = useRouter();
  const online = useOnline();
  const refresh = useCallback(() => router.refresh(), [router]);
  const active = overview.programmes.find((programme) => programme.status === 'active');
  const drafts = overview.programmes.filter((programme) => programme.status === 'draft' || programme.status === 'validated');
  const [draftId, setDraftId] = useState<string>();
  const draft = drafts.find((programme) => programme.id === draftId) ?? (drafts.length === 1 ? drafts[0] : undefined);
  const [chosen, setChosen] = useState<LoyaltyProgramType>();
  const [rewardsAcknowledged, setRewardsAcknowledged] = useState(false);
  const [branchId, setBranchId] = useState(branches[0]?.id ?? '');
  const [qr, setQr] = useState<{ branchId: string; url: string; joinLink: string } | null>(null);
  const [qrState, setQrState] = useState<'idle' | 'loading' | 'error'>('idle');
  const [state, action, pending] = useActionState(programmeAction, initial);
  const [rewardState, rewardAction, rewardPending] = useActionState(createRewardAction, initialReward);
  const [rewardKind, setRewardKind] = useState<string>('free_item');
  useEffect(() => { if (state.saved === 'activated') router.refresh(); }, [state.saved, router]);
  useEffect(() => { if (rewardState.success) router.refresh(); }, [rewardState, router]);

  const activated = state.saved === 'activated';
  if (active && !activated) return null;

  const type = draft?.type ?? chosen;
  const prizeRequired = type ? needsPrize(type) : false;
  const prizes = type ? eligiblePrizeRewards(rewards, type) : [];
  const activeRewards = rewards.filter((reward) => reward.status === 'active');
  const rewardsDone = prizeRequired ? prizes.length > 0 : activeRewards.length > 0 || rewardsAcknowledged;
  const qrReady = qr?.branchId === branchId && Boolean(branchId);
  const current = activated ? 'activation' : businessActivationStep({ type, hasDraft: Boolean(draft), rewardsDone, qrReady });
  const index = ORDER.indexOf(current);
  const labels = ORDER.map((id, i) => ({ id, label: g(`steps.${id}.title`), done: activated || i < index }));
  const eligible = overview.registry.filter((entry) => entry.available);

  async function loadQr() {
    if (!branchId || qrState === 'loading') return;
    setQrState('loading');
    try {
      const code = await getQrCodeAction(branchId);
      if (code.status !== 'active' || !code.token) throw new Error('unavailable');
      setQr({ branchId, url: new URL('/loyalty/' + encodeURIComponent(code.token), window.location.origin).href, joinLink: guidedJoinLink(code.token, window.location.origin) });
      setQrState('idle');
    } catch { setQrState('error'); }
  }

  const rewardForm = (kinds: readonly string[]) => (
    <form action={rewardAction} className="space-y-3 rounded-md border border-neutral-200 p-3" data-guide="guidance-reward-form">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="ugs-reward-name">{rf('nameLabel')}</Label>
        <Input id="ugs-reward-name" name="name" placeholder={rf('namePlaceholder')} required maxLength={120} />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="ugs-reward-type">{rf('typeLabel')}</Label>
        <Select id="ugs-reward-type" name="type" value={rewardKind} onChange={(event) => setRewardKind(event.target.value)}>
          {kinds.map((kind) => <option key={kind} value={kind}>{rf(({ points: 'typePoints', free_item: 'typeFreeItem', discount: 'typeDiscount', voucher: 'typeVoucher' } as const)[kind as 'points'])}</option>)}
        </Select>
      </div>
      {rewardKind === 'points' ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="ugs-reward-cost">{rf('pointsCostLabel')}</Label>
          <Input id="ugs-reward-cost" name="pointsCost" type="number" inputMode="numeric" min={1} required />
        </div>
      ) : rewardKind !== 'free_item' ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="ugs-reward-value">{rf('rewardValueLabel')}</Label>
          <Input id="ugs-reward-value" name="rewardValue" type="number" inputMode="decimal" min={0.01} step="0.01" required />
        </div>
      ) : null}
      <Button type="submit" disabled={rewardPending || !online}>{rewardPending ? rf('saving') : g('steps.rewards.create')}</Button>
      {rewardState.error ? <p role="alert" className="text-sm text-danger">{t('failed')}</p> : null}
    </form>
  );

  let body: React.ReactNode;
  if (activated) {
    body = (
      <div className="space-y-3" data-testid="ugs-business-complete">
        <p role="status" className="text-base font-semibold">{g('done.title')}</p>
        <p className="text-sm">{g('done.body')}</p>
        {qr ? <div className="w-fit rounded-md bg-white p-2"><QRCode value={qr.url} size={160} aria-label={g('done.showQr')} /></div> : null}
        {qr ? <JoinLinkCopy link={qr.joinLink} /> : null}
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          {qr ? null : <Link className="underline" href="/dashboard/branches">{g('done.showQr')}</Link>}
          <a className="underline" href="/dashboard/loyalty/scan">{g('done.serve')}</a>
          <Link className="underline" href="/dashboard/loyalty">{g('done.workspace')}</Link>
        </div>
      </div>
    );
  } else if (current === 'programme') {
    body = (
      <div className="space-y-3">
        <p className="text-sm">{g('steps.programme.body', { currency })}</p>
        {drafts.length > 1 ? (
          <div className="space-y-2">
            <p className="text-sm">{g('steps.programme.drafts')}</p>
            {drafts.map((entry) => <Button key={entry.id} type="button" variant="outline" className="w-full justify-start" onClick={() => setDraftId(entry.id)}>{p(`types.${entry.type}.name`)} · {p(`status.${entry.status}`)}</Button>)}
          </div>
        ) : null}
        <div className="grid gap-2 sm:grid-cols-2">
          {eligible.map((entry) => (
            <Button key={entry.type} type="button" variant="outline" className="h-auto min-h-11 justify-start whitespace-normal text-start" onClick={() => setChosen(entry.type)}>
              {p(`types.${entry.type}.name`)}
            </Button>
          ))}
        </div>
        {eligible.length === 0 ? <p role="status" className="text-sm">{g('steps.programme.none')}</p> : null}
      </div>
    );
  } else if (current === 'earning') {
    body = (
      <div className="space-y-3">
        <p className="text-sm">{g('steps.earning.body')}</p>
        {prizeRequired && prizes.length === 0 ? (
          <>
            <p className="text-sm font-medium">{g('steps.earning.prizeFirst')}</p>
            {rewardForm(type === 'LP-01' ? ['free_item'] : ['free_item', 'discount', 'voucher'])}
          </>
        ) : (
          <ProgrammeForm type={type!} currency={currency} config={{}} rewards={prizes.map(({ id, name }) => ({ id, name }))} guidanceBusinessId={businessId} onDraftSaved={refresh} />
        )}
        <Button type="button" variant="ghost" onClick={() => setChosen(undefined)}>{t('back')}</Button>
      </div>
    );
  } else if (current === 'rewards') {
    body = (
      <div className="space-y-3">
        <p className="text-sm">{g('steps.rewards.body')}</p>
        <p className="text-sm">{prizeRequired ? g('steps.rewards.required') : g('steps.rewards.optional')}</p>
        <p className="text-sm" role="status">{g('steps.rewards.count', { count: activeRewards.length })}</p>
        {rewardForm(prizeRequired ? (type === 'LP-01' ? ['free_item'] : ['free_item', 'discount', 'voucher']) : ['points', 'free_item', 'discount', 'voucher'])}
        {!prizeRequired ? <Button type="button" variant="outline" onClick={() => setRewardsAcknowledged(true)}>{g('steps.rewards.continueWithout')}</Button> : null}
      </div>
    );
  } else if (current === 'enrollment') {
    body = (
      <div className="space-y-3">
        <p className="text-sm">{g('steps.enrollment.body')}</p>
        {!branches.length ? (
          <>
            <p className="text-sm">{g('steps.enrollment.noBranch')}</p>
            <Link className="underline" href="/dashboard/branches">{g('steps.enrollment.addBranch')}</Link>
          </>
        ) : (
          <>
            <Label htmlFor="ugs-branch">{serve('branchLabel')}</Label>
            <Select id="ugs-branch" value={branchId} onChange={(event) => { setBranchId(event.target.value); setQr(null); }} disabled={qrState === 'loading'}>
              {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
            </Select>
            <Button type="button" disabled={!branchId || qrState === 'loading' || !online} onClick={() => void loadQr()}>{qrState === 'loading' ? t('working') : g('steps.enrollment.show')}</Button>
            {qrState === 'error' ? <p role="alert" className="text-sm">{g('steps.enrollment.unavailable')}</p> : null}
          </>
        )}
      </div>
    );
  } else {
    const missing = [!draft, !rewardsDone, !qrReady].some(Boolean);
    body = (
      <form action={action} className="space-y-3">
        <p className="text-sm">{g('steps.activation.body')}</p>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          <dt className="font-medium">{g('steps.activation.programme')}</dt><dd>{draft ? `${p(`types.${draft.type}.name`)} · ${p(`status.${draft.status}`)}` : g('steps.activation.missing')}</dd>
          <dt className="font-medium">{g('steps.activation.rewards')}</dt><dd>{rewardsDone ? (activeRewards.length ? g('steps.rewards.count', { count: activeRewards.length }) : g('steps.activation.notRequired')) : g('steps.activation.missing')}</dd>
          <dt className="font-medium">{g('steps.activation.enrollment')}</dt><dd>{qrReady ? g('steps.activation.complete') : g('steps.activation.missing')}</dd>
        </dl>
        {qr ? <div className="w-fit rounded-md bg-white p-2"><QRCode value={qr.url} size={128} aria-label={g('steps.enrollment.title')} /></div> : null}
        {qr ? <JoinLinkCopy link={qr.joinLink} /> : null}
        {missing ? <p role="alert" className="text-sm">{g('steps.activation.outstanding')}</p> : null}
        <p className="text-sm">{p('activation.changes')}</p>
        <p className="text-xs text-neutral-600">{p('activation.ownerOnly')}</p>
        <input type="hidden" name="intent" value="activate-guided" />
        <input type="hidden" name="programmeId" value={draft?.id ?? ''} />
        <input type="hidden" name="guidanceBusinessId" value={businessId} />
        <input type="hidden" name="branchId" value={branchId} />
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="confirm" value="yes" required className="mt-1" />{p('activation.confirm')}</label>
        <Button type="submit" disabled={pending || missing || !online}>{pending ? t('working') : p('actions.activate')}</Button>
        {state.errorCode ? <p role="alert" className="text-sm">{state.errorCode === 'OWNER_REQUIRED' ? g('steps.activation.ownerOnly') : p(`errors.${state.errorCode}`)}</p> : null}
      </form>
    );
  }

  return (
    <ActivationDialog scope={scope} title={g('title')} intro={current === 'programme' && !activated ? g('intro') : undefined} step={activated ? ORDER.length : index + 1} total={ORDER.length} steps={labels}>
      {!online ? <p role="status" className="text-sm">{t('offline')}</p> : null}
      <h3 className="text-base font-semibold">{activated ? g('done.title') : g(`steps.${current}.title`)}</h3>
      {body}
    </ActivationDialog>
  );
}
