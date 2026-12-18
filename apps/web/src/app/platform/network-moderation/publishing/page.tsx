import Link from 'next/link';
import { getLocale } from 'next-intl/server';
import { resolveExistingContentLocale } from '@echo-grid-feedback/shared-types';
import { notFound } from 'next/navigation';
import { ApiError, apiFetch } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import { readCookieLocale } from '@/lib/customer-language';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { canUsePlatform, moderationPath } from '../moderation';
import { PublishingWorkspace, type PublicationItem, type EditorInitial } from './publishing-workspace';

type Detail = { handle: string; revisions: Array<{ status: string; title: string | null; body: string; contentLocale: string; revisionNo: number }> };
const TABS = ['all', 'drafts', 'published', 'pending', 'restricted', 'rejected', 'archived', 'withdrawn'] as const;

export default async function OfficialPublishingPage({ searchParams }: { searchParams: Promise<{ tab?: string; edit?: string }> }) {
  if (!canUsePlatform(await getCurrentUser())) notFound();
  const { tab: rawTab, edit } = await searchParams;
  const tab = (TABS as readonly string[]).includes(rawTab ?? '') ? (rawTab as (typeof TABS)[number]) : 'all';
  let access: { isOwner: boolean; permissions: string[]; directPublishingEnabled: boolean; mediaPreflightEnabled?: boolean; mediaAttachmentsEnabled?: boolean; tidcsAvPreviewEnabled?: boolean } | undefined;
  let items: PublicationItem[] = []; let initial: EditorInitial | undefined; let unavailable = false;
  try {
    access = await apiFetch<{ isOwner: boolean; permissions: string[]; directPublishingEnabled: boolean; mediaPreflightEnabled?: boolean; mediaAttachmentsEnabled?: boolean; tidcsAvPreviewEnabled?: boolean }>(`${moderationPath}/access/me`, { cache: 'no-store' });
    if (!access.permissions.includes('network:author')) notFound();
    items = (await apiFetch<{ items: PublicationItem[] }>(`${moderationPath}/publications?tab=${tab}`, { cache: 'no-store' })).items;
    if (edit && /^[A-Za-z0-9_-]{22}$/.test(edit)) {
      const d = await apiFetch<Detail>(`${moderationPath}/publications/${edit}`, { cache: 'no-store' });
      const latest = d.revisions[0];
      if (latest) initial = { handle: d.handle, title: latest.title ?? '', body: latest.body, locale: latest.contentLocale, basedOn: latest.status };
    }
  } catch (error) {
    rethrowControlFlow(error);
    if (error instanceof ApiError && [401, 403, 404].includes(error.status)) notFound();
    unavailable = true;
  }
  const contentLocale = resolveExistingContentLocale((await readCookieLocale()) ?? (await getLocale()));
  return (
    <div className="space-y-4">
      <Link className="underline" href={moderationPath}>Community moderation</Link>
      {access && (access.isOwner || access.permissions.includes('network:view_publication_audit')) && (
        <Link className="ml-4 underline" href={`${moderationPath}/access`}>Official Media Access</Link>
      )}
      <PublishingWorkspace items={items} tab={tab} initial={initial} defaultLocale={contentLocale} unavailable={unavailable}
        capabilities={{ canPublish: !!access?.permissions.includes('network:publish_direct'), directEnabled: access?.directPublishingEnabled ?? false, mediaPreflightEnabled: access?.mediaPreflightEnabled === true, mediaAttachmentsEnabled: access?.mediaAttachmentsEnabled === true, tidcsAvPreviewEnabled: access?.tidcsAvPreviewEnabled === true }} />
    </div>
  );
}
