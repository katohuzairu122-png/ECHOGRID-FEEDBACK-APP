'use client';

import { useActionState } from 'react';
import { useTranslations } from 'next-intl';
import type { TeamActionState } from '@/lib/actions/team';
import { Button } from '@/components/ui';

const initialState: TeamActionState = {};
const selectClass = 'h-9 rounded-md border border-neutral-300 bg-white px-2 text-sm';

/** Change one member's role and branch access. A refusal is shown next to the form; it never replaces the page. */
export function TeamAccessForm({
  action,
  roleId,
  branchId,
  roles,
  branches,
}: {
  action: (state: TeamActionState, formData: FormData) => Promise<TeamActionState>;
  roleId: string;
  branchId: string | null;
  roles: ReadonlyArray<{ id: string; name: string }>;
  branches: ReadonlyArray<{ id: string; name: string }>;
}) {
  const t = useTranslations('auth.teamAccess');
  const [state, formAction, pending] = useActionState(action, initialState);
  return (
    <form action={formAction} className="flex flex-col gap-1">
      <div className="flex flex-wrap gap-2">
        <select aria-label={t('role')} name="roleId" defaultValue={roleId} className={selectClass}>
          {roles.map((role) => (
            <option key={role.id} value={role.id}>
              {role.name}
            </option>
          ))}
        </select>
        <select
          aria-label={t('access')}
          name="branchId"
          defaultValue={branchId ?? ''}
          className={selectClass}
        >
          <option value="">{t('allBranches')}</option>
          {branches.map((branch) => (
            <option key={branch.id} value={branch.id}>
              {branch.name}
            </option>
          ))}
        </select>
        <Button size="sm" variant="outline" type="submit" disabled={pending}>
          {t('save')}
        </Button>
      </div>
      {state.error && (
        <p role="alert" className="max-w-xs text-xs text-danger">
          {t(`errors.${state.error}`)}
        </p>
      )}
    </form>
  );
}
