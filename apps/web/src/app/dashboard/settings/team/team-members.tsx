'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type { TeamActionState } from '@/lib/actions/team';
import { Button } from '@/components/ui';
import { DataTable } from '@/components/ds/data-table';
import { DetailDrawer } from '@/components/ds/detail-drawer';
import { ConfirmDialog } from '@/components/ds/confirm-dialog';
import { TeamAccessForm } from './team-access-form';

export interface TeamMemberRow {
  id: string;
  name: string;
  email: string;
  roleId: string;
  roleName: string;
  branchId: string | null;
  branchLabel: string;
  updateAction: (state: TeamActionState, formData: FormData) => Promise<TeamActionState>;
  revokeAction: (state: TeamActionState) => Promise<TeamActionState>;
}

/**
 * GLOBAL-UX-02: the team members as the shared responsive data table. Editing a member's access opens the shared detail drawer;
 * revoking asks for confirmation in the shared confirmation dialog first. The actions are the same server actions as before
 * (authorization stays on the server); only the presentation changed.
 */
export function TeamMembers({
  members,
  roles,
  branches,
  empty,
}: {
  members: TeamMemberRow[];
  roles: ReadonlyArray<{ id: string; name: string }>;
  branches: ReadonlyArray<{ id: string; name: string }>;
  empty: string;
}) {
  const t = useTranslations('auth.teamAccess');
  const router = useRouter();
  const [openId, setOpenId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const open = members.find((m) => m.id === openId) ?? null;
  const confirm = members.find((m) => m.id === confirmId) ?? null;

  return (
    <>
      <DataTable
        caption={t('membersTitle')}
        rows={members}
        rowKey={(m) => m.id}
        empty={empty}
        columns={[
          {
            key: 'member',
            header: t('email'),
            primary: true,
            cell: (m) => (
              <div className="flex min-w-0 flex-col items-start gap-1">
                <span className="font-medium">{m.name}</span>
                <bdi dir="ltr" className="break-all text-sm font-normal opacity-70">
                  {m.email}
                </bdi>
                <Button
                  size="sm"
                  variant="outline"
                  className="min-h-11"
                  aria-label={`${t('access')}: ${m.name}`}
                  onClick={() => {
                    setError(null);
                    setOpenId(m.id);
                  }}
                >
                  {t('access')}
                </Button>
              </div>
            ),
          },
          { key: 'role', header: t('role'), cell: (m) => m.roleName },
          { key: 'access', header: t('access'), cell: (m) => m.branchLabel },
        ]}
      />
      <DetailDrawer
        open={open !== null}
        onOpenChange={(next) => {
          if (!next) setOpenId(null);
        }}
        title={open?.name ?? ''}
        closeLabel={t('cancel')}
      >
        {open ? (
          <div className="flex flex-col gap-4">
            <p className="break-all text-sm opacity-70">
              <bdi dir="ltr">{open.email}</bdi>
            </p>
            <TeamAccessForm
              action={open.updateAction}
              roleId={open.roleId}
              branchId={open.branchId}
              roles={roles}
              branches={branches}
            />
            <Button
              variant="outline"
              className="min-h-11 self-start"
              onClick={() => setConfirmId(open.id)}
            >
              {t('revoke')}
            </Button>
          </div>
        ) : null}
      </DetailDrawer>
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(next) => {
          if (!next) setConfirmId(null);
        }}
        title={t('revoke')}
        description={confirm ? `${confirm.name} · ${confirm.email}` : ''}
        confirmLabel={pending ? t('revoking') : t('revoke')}
        cancelLabel={t('cancel')}
        destructive
        pending={pending}
        onConfirm={() => {
          if (!confirm) return;
          startTransition(async () => {
            const result = await confirm.revokeAction({});
            if (result.error) {
              setError(result.error);
            } else {
              setConfirmId(null);
              setOpenId(null);
              router.refresh();
            }
          });
        }}
      />
      {error ? (
        <p role="alert" className="text-xs text-danger">
          {t(`errors.${error}`)}
        </p>
      ) : null}
    </>
  );
}
