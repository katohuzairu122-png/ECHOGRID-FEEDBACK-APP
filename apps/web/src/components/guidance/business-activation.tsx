'use client';

import { useActionState, useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import QRCode from 'react-qr-code';
import type { BranchDto, LoyaltyProgramType, LoyaltyRewardDto } from '@echo-grid-feedback/shared-types';
import { Button, Select } from '@/components/ui';
import { ActivationDialog } from './activation-dialog';
import { ProgrammeForm } from '@/components/loyalty-programmes/programme-form';
import { eligiblePrizeRewards, type ProgrammesOverviewDto } from '@/lib/loyalty-programmes';
import { programmeAction, type ProgrammeFormState } from '@/lib/actions/loyalty-programmes';
import { getQrCodeAction } from '@/lib/actions/qr-codes';

const initial: ProgrammeFormState = {};

export function BusinessActivation({ scope, businessId, currency, overview, rewards, branches }: {
  scope: string; businessId: string; currency: string; overview: ProgrammesOverviewDto; rewards: LoyaltyRewardDto[]; branches: BranchDto[];
}) {
  const t = useTranslations();
  const p = useTranslations('loyalty.programmes');
  const router = useRouter();
  const refresh = useCallback(() => router.refresh(), [router]);
  const active = overview.programmes.some((programme) => programme.status === 'active');
  const drafts = overview.programmes.filter((programme) => programme.status === 'draft' || programme.status === 'validated');
  const [draftId, setDraftId] = useState<string>();
  const draft = drafts.find((programme) => programme.id === draftId) ?? (drafts.length === 1 ? drafts[0] : undefined);
  const [type, setType] = useState<LoyaltyProgramType | undefined>(draft?.type);
  const [branchId, setBranchId] = useState(branches[0]?.id ?? '');
  const [qr, setQr] = useState<{ branchId: string; url: string } | null>(null);
  const [pendingQr, setPendingQr] = useState(false);
  const [qrError, setQrError] = useState(false);
  const [state, action, pending] = useActionState(programmeAction, initial);
  useEffect(() => { if (state.saved === 'activated') router.refresh(); }, [state.saved, router]);
  if (active && state.saved !== 'activated') return null;
  const selected = draft?.type ?? type;
  const qrReady = qr?.branchId === branchId;
  const step = active ? 4 : !selected ? 1 : !draft ? 2 : !qrReady ? 3 : 4;
  const eligible = overview.registry.filter((entry) => entry.available);
  return (
    <ActivationDialog scope={scope} title={t('loyalty.programmes.setup.title')} step={step} total={4}>
      {active ? (
        <div className="space-y-3">
          <p role="status">{t('loyalty.programmes.saved.activated')}</p>
          {qr ? <QRCode value={qr.url} size={160} /> : null}
          <a className="block underline" href="/dashboard/loyalty/scan">{t('loyalty.staff.serve.title')}</a>
        </div>
      ) : drafts.length > 1 && !draft ? (
        <div className="space-y-3">
          <p>{p('others.title')}</p>
          {drafts.map((entry) => <Button key={entry.id} type="button" variant="outline" onClick={() => { setDraftId(entry.id); setQr(null); }}>{p(`types.${entry.type}.name`)} · {p(`status.${entry.status}`)}</Button>)}
        </div>
      ) : !selected ? (
        <div className="space-y-2">
          <p>{t('loyalty.programmes.choose.body')}</p>
          {eligible.map((entry) => <Button key={entry.type} type="button" variant="outline" onClick={() => setType(entry.type)}>{p(`types.${entry.type}.name`)}</Button>)}
          {eligible.length === 0 && <p role="status">{t('loyalty.programmes.errors.FAILED')}</p>}
        </div>
      ) : !draft ? (
        <div className="space-y-3">
          <p>{t('loyalty.programmes.configure.title')}</p>
          {eligiblePrizeRewards(rewards, selected).length === 0 && !['LP-02', 'LP-03', 'LP-06'].includes(selected) ? <a href="/dashboard/loyalty/rewards" className="underline">{t('loyalty.staff.rewardForm.create')}</a> : null}
          <ProgrammeForm type={selected} currency={currency} config={{}} rewards={eligiblePrizeRewards(rewards, selected).map(({ id, name }) => ({ id, name }))} guidanceBusinessId={businessId} onDraftSaved={refresh} />
          <Button type="button" variant="ghost" onClick={() => setType(undefined)}>{t('common.workspace.back')}</Button>
        </div>
      ) : !qrReady ? (
        <div className="space-y-3">
          <p>{t('branches.qr.joinLinkLabel')}</p>
          {!branches.length ? <a href="/dashboard/branches" className="underline">{t('branches.workspace.create')}</a> : (
            <>
              <label htmlFor="ugs-branch">{t('loyalty.staff.serve.branchLabel')}</label>
              <Select id="ugs-branch" value={branchId} onChange={(e) => { setBranchId(e.target.value); setQr(null); }} disabled={pendingQr}>
                {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
              </Select>
              <Button type="button" disabled={!branchId || pendingQr} onClick={async () => {
                setPendingQr(true); setQrError(false);
                try {
                  const code = await getQrCodeAction(branchId);
                  if (code.status !== 'active' || !code.token) throw new Error('Unavailable');
                  setQr({ branchId, url: new URL('/loyalty/' + encodeURIComponent(code.token), window.location.origin).href });
                } catch { setQrError(true); } finally { setPendingQr(false); }
              }}>{t('branches.qr.title')}</Button>
              {qrError && <p role="alert">{t('loyalty.programmes.errors.FAILED')}</p>}
            </>
          )}
        </div>
      ) : (
        <form action={action} className="space-y-3">
          <p>{t('loyalty.programmes.activation.title')}</p>
          <p className="text-sm">{p('activation.changes')}</p>
          <p className="text-sm">{p('activation.ownerOnly')}</p>
          <p>{p(`types.${draft.type}.name`)}</p>
          <QRCode value={qr.url} size={160} />
          <input type="hidden" name="intent" value="activate-guided" />
          <input type="hidden" name="programmeId" value={draft.id} />
          <input type="hidden" name="guidanceBusinessId" value={businessId} />
          <input type="hidden" name="branchId" value={branchId} />
          <label className="flex items-start gap-2"><input type="checkbox" name="confirm" value="yes" required />{p('activation.confirm')}</label>
          <Button type="submit" disabled={pending}>{p('actions.activate')}</Button>
          {state.errorCode && <p role="alert">{p(`errors.${state.errorCode}`)}</p>}
        </form>
      )}
    </ActivationDialog>
  );
}
