import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ApiError, apiFetch } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { canModerate, moderationPath } from '../moderation';
import { PublishingWorkspace, type PublicationItem, type EditorInitial } from './publishing-workspace';

type Detail = { handle: string; revisions: Array<{ status: string; title: string | null; body: string; contentLocale: string; revisionNo: number }> };
const TABS = ['all', 'drafts', 'published', 'pending', 'restricted', 'rejected', 'archived', 'withdrawn'] as const;

export default async function OfficialPublishingPage({ searchParams }: { searchParams: Promise<{ tab?: string; edit?: string }> }) {
  if (!canModerate(await getCurrentUser())) notFound();
  const { tab: rawTab, edit } = await searchParams;
  const tab = (TABS as readonly string[]).includes(rawTab ?? '') ? (rawTab as (typeof TABS)[number]) : 'all';
  let items: PublicationItem[] = []; let initial: EditorInitial | undefined; let unavailable = false;
  try {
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
  return (
    <div className="space-y-4">
      <Link className="underline" href={moderationPath}>Community moderation</Link>
      <PublishingWorkspace items={items} tab={tab} initial={initial} unavailable={unavailable} />
    </div>
  );
}
