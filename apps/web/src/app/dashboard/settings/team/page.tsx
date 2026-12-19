import Link from 'next/link';
import { getFormatter, getTranslations } from 'next-intl/server';
import { redirect } from 'next/navigation';
import { getActiveBusiness } from '@/lib/business';
import { apiFetch } from '@/lib/api-client';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';
import { InviteForm } from './invite-form';
import {
  cancelInvitationAction,
  resendInvitationAction,
  revokeTeamAccessAction,
  updateTeamAccessAction,
} from '@/lib/actions/team';
import { TeamActionButton } from './team-action-button';
import { TeamMembers } from './team-members';

type TeamData = {
  members: Array<{
    id: string;
    userId: string;
    userEmail: string;
    userFullName: string;
    roleId: string;
    roleName: string;
    branchId: string | null;
  }>;
  invitations: Array<{
    id: string;
    email: string;
    roleId: string;
    branchId: string | null;
    expiresAt: string;
    role: { name: string };
    branch: { name: string } | null;
  }>;
  roles: Array<{ id: string; name: string }>;
  branches: Array<{ id: string; name: string }>;
};

export default async function TeamSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ branch?: string }>;
}) {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const data = await apiFetch<TeamData>('/team', { businessId: business.id });
  const [t, branchCopy, format] = await Promise.all([
    getTranslations('auth.teamAccess'),
    getTranslations('branches.workspace'),
    getFormatter(),
  ]);
  const requested = (await searchParams).branch;
  const selected = requested ? data.branches.find((branch) => branch.id === requested) : null;
  const visibleMembers = selected
    ? data.members.filter((member) => member.branchId === selected.id)
    : data.members;
  const visibleInvites = selected
    ? data.invitations.filter((invite) => invite.branchId === selected.id)
    : data.invitations;
  const branchName = (id: string | null) =>
    id ? (data.branches.find((b) => b.id === id)?.name ?? t('selectedBranch')) : t('allBranches');
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold text-neutral-900">{t('title')}</h1>
        <p className="text-sm text-neutral-500">{t('description', { name: business.name })}</p>
      </div>
      {selected && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm">
          <p>{branchCopy('teamFiltered', { name: selected.name })}</p>
          <Link
            href="/dashboard/settings/team"
            className="font-medium text-brand-700 hover:underline"
          >
            {branchCopy('clearTeamFilter')}
          </Link>
        </div>
      )}
      <Card>
        <CardHeader>
          <CardTitle>{t('inviteTitle')}</CardTitle>
          <CardDescription>{t('inviteHint', { days: 7 })}</CardDescription>
        </CardHeader>
        <CardContent>
          <InviteForm roles={data.roles} branches={data.branches} defaultBranchId={selected?.id} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{t('membersTitle')}</CardTitle>
          <CardDescription>{t('membersHint')}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <TeamMembers
            empty={t('membersEmpty')}
            roles={data.roles}
            branches={data.branches}
            members={visibleMembers.map((member) => ({
              id: member.id,
              name: member.userFullName,
              email: member.userEmail,
              roleId: member.roleId,
              roleName: member.roleName,
              branchId: member.branchId,
              branchLabel: branchName(member.branchId),
              updateAction: updateTeamAccessAction.bind(null, member.id),
              revokeAction: revokeTeamAccessAction.bind(null, member.id),
            }))}
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{t('pendingTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {visibleInvites.length === 0 ? (
            <p className="text-sm text-neutral-500">{t('pendingEmpty')}</p>
          ) : (
            visibleInvites.map((invitation) => (
              <div
                key={invitation.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-neutral-200 p-4"
              >
                <div>
                  <p className="font-medium">
                    <bdi dir="ltr">{invitation.email}</bdi>
                  </p>
                  <p className="text-sm text-neutral-500">
                    {invitation.role.name} · {invitation.branch?.name ?? t('allBranches')} ·{' '}
                    {t('expires', {
                      date: format.dateTime(new Date(invitation.expiresAt), {
                        dateStyle: 'medium',
                      }),
                    })}
                  </p>
                </div>
                <div className="flex gap-2">
                  <TeamActionButton
                    action={resendInvitationAction.bind(null, invitation.id)}
                    label={t('resend')}
                    pendingLabel={t('resending')}
                  />
                  <TeamActionButton
                    action={cancelInvitationAction.bind(null, invitation.id)}
                    label={t('cancel')}
                    pendingLabel={t('cancelling')}
                  />
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
