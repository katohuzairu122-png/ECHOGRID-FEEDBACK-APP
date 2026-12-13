import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ApiError, apiFetch } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { canUsePlatform, moderationPath } from '../moderation';
import { AccessWorkspace, type Delegation, type Activity } from './access-workspace';

/** MEDIA-01-RBAC-01 Official Media Access. Owner-only management; the audit view is also open to an Owner-delegated audit reader. Nothing here decides authority: the API does. */
export default async function OfficialMediaAccessPage() {
  if (!canUsePlatform(await getCurrentUser())) notFound();
  let me: { isOwner: boolean; permissions: string[] } | undefined; let items: Delegation[] = []; let activity: Activity | undefined; let unavailable = false;
  try {
    me = await apiFetch<{ isOwner: boolean; permissions: string[] }>(`${moderationPath}/access/me`, { cache: 'no-store' });
    if (me.isOwner) items = (await apiFetch<{ items: Delegation[] }>(`${moderationPath}/access/delegations`, { cache: 'no-store' })).items;
    if (me.permissions.includes('network:view_publication_audit')) activity = await apiFetch<Activity>(`${moderationPath}/access/activity`, { cache: 'no-store' });
  } catch (error) {
    rethrowControlFlow(error);
    if (error instanceof ApiError && [401, 403, 404].includes(error.status)) notFound();
    unavailable = true;
  }
  if (me && !me.isOwner && !activity) notFound();
  return (
    <div className="space-y-4">
      <Link className="underline" href={`${moderationPath}/publishing`}>Official publishing</Link>
      <AccessWorkspace isOwner={!!me?.isOwner} items={items} activity={activity} unavailable={unavailable} />
    </div>
  );
}
