'use client';

import { startTransition, useActionState, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { inviteTeamMemberAction, type TeamActionState } from '@/lib/actions/team';
import { Button, Input, Label } from '@/components/ui';
import { GuidedFlowDialog, useGuidedFlow } from '@/components/guided-flow';

type Option = { id: string; name: string };
const STEPS = ['email', 'role', 'access'] as const;
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const select = 'h-10 rounded-md border border-neutral-300 bg-white px-3 text-sm';

/**
 * GUIDED-UX-01G: staff invitation as three guided steps (email, role, access) with the summary and the explicit "Invite user" gate on the last
 * one. The server action, its permission checks and its error codes are unchanged; this only collects the same three fields one step at a time.
 */
export function InviteForm({
  roles,
  branches,
  defaultBranchId,
}: {
  roles: Option[];
  branches: Option[];
  defaultBranchId?: string | undefined;
}) {
  const t = useTranslations('auth.teamAccess');
  const tb = useTranslations('dashboard.surveys.builder');
  const [state, action, pending] = useActionState<TeamActionState, FormData>(inviteTeamMemberAction, {});
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [roleId, setRoleId] = useState(roles[0]?.id ?? '');
  const [branchId, setBranchId] = useState(defaultBranchId ?? '');
  const flow = useGuidedFlow({
    steps: STEPS,
    issueCount: (id) => (id === 'email' ? (EMAIL_SHAPE.test(email.trim()) ? 0 : 1) : id === 'role' ? (roleId ? 0 : 1) : 0),
  });
  const { reset } = flow;

  useEffect(() => {
    if (state.success !== 'invited') return;
    setOpen(false); setEmail(''); setRoleId(roles[0]?.id ?? ''); setBranchId(defaultBranchId ?? ''); reset();
  }, [state.success, roles, defaultBranchId, reset]);

  const confirm = () => {
    const form = new FormData();
    form.set('email', email.trim());
    form.set('roleId', roleId);
    form.set('branchId', branchId);
    startTransition(() => action(form));
  };
  const labelOf = (list: Option[], id: string, fallback: string) => list.find((o) => o.id === id)?.name ?? fallback;
  const steps = STEPS.map((id) => ({ id, label: t(id) }));

  return (
    <div className="flex flex-col gap-3">
      <div><Button type="button" onClick={() => setOpen(true)} disabled={pending}>{pending ? t('sending') : t('invite')}</Button></div>
      <GuidedFlowDialog
        open={open}
        onOpenChange={setOpen}
        flow={flow}
        steps={steps}
        title={t('inviteTitle')}
        pending={pending}
        canConfirm={Boolean(roleId) && EMAIL_SHAPE.test(email.trim())}
        onConfirm={confirm}
        testId="invite-dialog"
        labels={{ steps: tb('stepsLabel'), statusText: `${flow.index + 1}/${flow.count}`, back: tb('back'), next: tb('next'), close: t('cancel'), confirm: pending ? t('sending') : t('invite') }}
      >
        {flow.stepId === 'email' && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="invite-email">{t('email')}</Label>
            <Input dir="ltr" id="invite-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
          </div>
        )}
        {flow.stepId === 'role' && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="invite-role">{t('role')}</Label>
            <select id="invite-role" value={roleId} onChange={(e) => setRoleId(e.target.value)} className={select}>
              {roles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}
            </select>
          </div>
        )}
        {flow.stepId === 'access' && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="invite-branch">{t('access')}</Label>
              <select id="invite-branch" value={branchId} onChange={(e) => setBranchId(e.target.value)} className={select}>
                <option value="">{t('allBranches')}</option>
                {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
              </select>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm" data-testid="invite-summary">
              <dt className="font-medium">{t('email')}</dt><dd dir="ltr">{email.trim()}</dd>
              <dt className="font-medium">{t('role')}</dt><dd>{labelOf(roles, roleId, '')}</dd>
              <dt className="font-medium">{t('access')}</dt><dd>{labelOf(branches, branchId, t('allBranches'))}</dd>
            </dl>
          </div>
        )}
        {flow.showErrors && flow.stepId === 'email' ? <p role="alert" className="mt-2 text-sm text-danger">{t('errors.invalid')}</p> : null}
        {state.error ? <p role="alert" className="mt-3 text-sm text-danger">{t(`errors.${state.error}`)}</p> : null}
      </GuidedFlowDialog>
      {state.success && (
        <p role="status" className="text-sm text-success">{t(`success.${state.success}`)}</p>
      )}
    </div>
  );
}
