'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useActionState, useMemo, useRef, useState } from 'react';
import { parseOfficialContent, OFFICIAL_MAX_BODY_CHARS, OFFICIAL_MAX_TITLE_CHARS } from '@echo-grid-feedback/shared-types';
import { Badge, Button, Input, Label } from '@/components/ui';
import { RichContent } from '@/components/rich-content/rich-content';
import { locales, moderationPath } from '../moderation';
import { manageAction, publishingAction, type PublishingState } from './actions';
import { PublisherIdentity } from '@/components/rich-content/publisher-identity';
import { FormatToolbar } from '@/components/rich-content/format-toolbar';
import { describeFinding, describePublish } from './status';
import { TidcsAvPanel } from './tidcs-av-panel';
import { OfficialAttachmentPanel } from './official-attachment-panel';
import { MediaPreflightPanel } from './media-preflight-panel';

export interface PublicationItem {
  handle: string; title: string | null; excerpt: string; contentLocale: string; state: string; displayStatus: string; pinned: boolean;
  revisionNo: number; latestRevisionStatus: string; approvals: number; reasonCode: string | null; publishedAt: string | null; expiresAt: string | null; createdAt: string;
}
export interface PublishingCapabilities { canPublish: boolean; directEnabled: boolean; mediaPreflightEnabled?: boolean; mediaAttachmentsEnabled?: boolean; tidcsAvPreviewEnabled?: boolean }
export interface EditorInitial { handle: string; title: string; body: string; locale: string; basedOn: string }

const TABS: Array<[string, string]> = [['all', 'All'], ['drafts', 'Drafts'], ['published', 'Published'], ['pending', 'Pending review'], ['restricted', 'Restricted'], ['rejected', 'Rejected'], ['archived', 'Archived / expired'], ['withdrawn', 'Withdrawn']];
const STATUS_LABEL: Record<string, string> = {
  draft: 'Draft — not public', pending_review: 'Pending review — not public', published: 'Published', published_with_draft_edit: 'Published (unpublished edit in draft)',
  published_with_pending_edit: 'Published (edit pending review)', restricted: 'Restricted by moderation — not public', rejected: 'Rejected — not public', archived: 'Archived — not public',
  expired: 'Expired — not public', withdrawn: 'Withdrawn — not public',
};
const field = 'w-full rounded-md border border-neutral-300 bg-neutral-50 p-2 text-sm text-neutral-900';

function Composer({ initial, defaultLocale, capabilities }: { initial: EditorInitial | undefined; defaultLocale: (typeof locales)[number]; capabilities: PublishingCapabilities }) {
  const editor = useTranslations('loyalty.richEditor');
  const common = useTranslations('common');
  const draft = useTranslations('platform.legalAdmin');
  const direct = capabilities.canPublish && capabilities.directEnabled;
  const [state, act, pending] = useActionState<PublishingState, FormData>(publishingAction, {});
  const [title, setTitle] = useState(initial?.title ?? '');
  const [body, setBody] = useState(initial?.body ?? '');
  const [locale, setLocale] = useState(initial?.locale ?? defaultLocale);
  const contentDirection = locale === 'ar' ? 'rtl' : 'ltr';
  const area = useRef<HTMLTextAreaElement>(null);
  const handle = state.handle ?? initial?.handle ?? '';
  const parsed = useMemo(() => parseOfficialContent(body), [body]);
  const count = [...body.normalize('NFC')].length;
  const over = count > OFFICIAL_MAX_BODY_CHARS;
  const verdict = state.result ? describePublish(state.result) : null;


  return (
    <section aria-labelledby="compose-title" className="min-w-0 space-y-4 rounded-xl border border-neutral-200 bg-neutral-50 p-4">
      <div>
        <h2 id="compose-title" className="text-xl font-semibold">{editor('createPost')}</h2>
        <p className="text-sm text-neutral-600">Share updates, offers, stories or announcements with the Tentaship community.</p>
      </div>
      <p className="flex flex-wrap items-center gap-2 text-sm"><span className="font-medium">Post as</span><Badge>Tentaship Media (Official)</Badge>
        <span className="text-neutral-600">Audience: all signed-in customers in the Community Feed. Publishing is {`immediate only when screening passes`}.</span></p>
      <PublisherIdentity kind="official" name="Tentaship Media" roleLabel={editor('identityOfficial')} publishingAs={editor('publishingAs')} />
      <form action={act} className="space-y-4" noValidate>
        <input type="hidden" name="handle" value={handle} />
        <div className="space-y-1">
          <Label htmlFor="pub-title">Post title</Label>
          <Input id="pub-title" name="title" lang={locale} dir={contentDirection} value={title} maxLength={OFFICIAL_MAX_TITLE_CHARS} onChange={(e) => setTitle(e.target.value)} placeholder="Enter a clear and engaging title" aria-describedby="pub-title-count" />
          <p id="pub-title-count" className="text-right text-xs text-neutral-600">{[...title].length} / {OFFICIAL_MAX_TITLE_CHARS}</p>
        </div>
        <div className="space-y-1">
          <Label htmlFor="pub-lang">{common('language.label')}</Label>
          <select id="pub-lang" name="locale" className={field} value={locale} onChange={(e) => setLocale(e.target.value)}>
            {locales.map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="pub-body">Content</Label>
          <FormatToolbar area={area} value={body} onChange={setBody} labels={{ formatting: editor('formatting'), heading: editor('heading'), bold: editor('bold'), italic: editor('italic'), bullet: editor('bullet'), numbered: editor('numbered'), quote: editor('quote'), link: editor('link') }} />
          <textarea id="pub-body" name="body" lang={locale} dir={contentDirection} ref={area} value={body} onChange={(e) => setBody(e.target.value)} rows={12} className={field}
            placeholder="Write your post here… You can use bold, italic, lists, links, hashtags and mentions." aria-describedby="pub-body-count pub-body-help" aria-invalid={over || undefined} />
          <p id="pub-body-count" aria-live="polite" className={`text-right text-xs ${over ? 'font-semibold text-red-600' : 'text-neutral-600'}`}>{count} / {OFFICIAL_MAX_BODY_CHARS.toLocaleString('en')}{over ? ' — too long' : ''}</p>
          <p id="pub-body-help" className="text-xs text-neutral-600">Formatting: # heading, **bold**, *italic*, - bullets, 1. numbers, &gt; quotation, [text](https://link), #hashtag, @business-url-name. HTML is never allowed.</p>
        </div>
        {(parsed.hashtags.length > 0 || parsed.mentions.length > 0) && (
          <div className="space-y-1 text-sm" aria-label="Detected hashtags and mentions">
            <p><span className="font-medium">Hashtags ({parsed.hashtags.length}/10): </span>{parsed.hashtags.map((h) => <Badge key={h} className="mr-1">#{h}</Badge>)}</p>
            <p><span className="font-medium">Mentions ({parsed.mentions.length}/5): </span>{parsed.mentions.map((m) => <Badge key={m} className="mr-1">@{m}</Badge>)}</p>
          </div>
        )}
        {!direct && (
          <p role="note" className="rounded-md border border-neutral-300 bg-neutral-100 p-2 text-sm text-neutral-800">
            {capabilities.canPublish
              ? 'Official direct publishing is not switched on yet. Your drafts are saved and can be submitted for the independent two-approver review.'
              : 'Your account holds no official publishing authority. You can draft and submit for the independent two-approver review; only the platform owner, or a publisher the owner has authorized, can publish directly.'}
          </p>
        )}
        <fieldset className="space-y-1 text-sm text-neutral-600" disabled>
          <legend className="font-medium text-neutral-900">Not available yet</legend>
          <p>Scheduling and audience targeting are not enabled for publication. This post goes to all Feed viewers.</p>
        </fieldset>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" name="operation" value="preview" variant="outline" disabled={pending}>Check content</Button>
          <Button type="submit" name="operation" value="save" variant="outline" disabled={pending}>{draft('saveDraft')}</Button>
          {direct
            ? <Button type="submit" name="operation" value="publish" disabled={pending || over || body.trim() === ''}>{pending ? 'Working…' : 'Publish'}</Button>
            : <Button type="submit" name="operation" value="submit" disabled={pending || over || body.trim() === ''}>{pending ? 'Working…' : 'Submit for review'}</Button>}
        </div>
      </form>
      {capabilities.mediaAttachmentsEnabled && <OfficialAttachmentPanel key={handle} handle={handle} refreshKey={state.at ?? ''} />}
      {capabilities.tidcsAvPreviewEnabled && handle && <TidcsAvPanel key={handle} handle={handle} refreshKey={state.at ?? ''} />}
      {capabilities.mediaPreflightEnabled && !capabilities.mediaAttachmentsEnabled && <MediaPreflightPanel />}
      <div role="status" aria-live="polite" className="space-y-2 text-sm">
        {state.error && <p role="alert" className="text-red-600">{state.error}</p>}
        {state.submitted && <p>Submitted for review at {state.at ? state.at.slice(11, 19) : ''} UTC. It is not public until two other approvers approve it.</p>}
        {state.saved && !state.result && <p>Draft saved{state.at ? ` at ${state.at.slice(11, 19)} UTC` : ''}. It is not public.</p>}
        {verdict && (
          <p className={verdict.tone === 'success' ? 'font-medium text-green-700' : verdict.tone === 'pending' ? 'font-medium text-amber-700' : 'font-medium text-red-700'}>
            {verdict.title}. <span className="font-normal">{verdict.detail}</span>
          </p>
        )}
        {state.findings && state.findings.length > 0 && (
          <ul className="list-disc pl-5">{state.findings.map((f, i) => <li key={`${f.code}${i}`}>{describeFinding(f.code)}</li>)}</ul>
        )}
        {state.findings && state.findings.length === 0 && !state.result && <p>Content check: no problems found. Publishing will run the same check again on the server.</p>}
        {handle && <p>Post reference <code>{handle}</code></p>}
      </div>
      <section aria-labelledby="preview-title" className="space-y-2 rounded-lg border border-neutral-200 bg-white p-3">
        <h3 id="preview-title" className="text-sm font-semibold uppercase tracking-wide text-neutral-600">Preview — as customers will see it</h3>
        <div lang={locale} dir={contentDirection}>
          {title.trim() && <p className="text-lg font-semibold">{title}</p>}
          {body.trim() ? <RichContent body={body} /> : <p className="text-sm text-neutral-600">Nothing to preview yet.</p>}
        </div>
      </section>
    </section>
  );
}

function Row({ item }: { item: PublicationItem }) {
  const [state, act, pending] = useActionState(manageAction, {});
  const live = item.displayStatus.startsWith('published');
  return (
    <li className="space-y-2 rounded-lg border border-neutral-200 bg-white p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge>{STATUS_LABEL[item.displayStatus] ?? item.displayStatus}</Badge>
        {item.pinned && <Badge>Pinned</Badge>}
        <span className="text-xs text-neutral-600">Revision {item.revisionNo}{item.approvals > 0 ? ` · ${item.approvals} approval(s)` : ''}</span>
      </div>
      <p className="font-medium">{item.title ?? 'Untitled'}</p>
      <p className="break-words text-sm text-neutral-700">{item.excerpt}</p>
      {item.reasonCode && <p className="text-sm text-red-700">Reason: {item.reasonCode.replaceAll('_', ' ')}</p>}
      {item.publishedAt && <p className="text-xs text-neutral-600">Published <time dateTime={item.publishedAt}>{item.publishedAt.slice(0, 10)}</time>{item.expiresAt ? ` · expires ${item.expiresAt.slice(0, 10)}` : ''}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {item.state !== 'withdrawn' && <Link className="underline text-sm" href={`${moderationPath}/publishing?edit=${item.handle}`}>{live ? 'Edit (publishes as a new revision)' : 'Edit'}</Link>}
        <form action={act} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="handle" value={item.handle} />
          {item.state === 'published' && <><Button type="submit" name="action" value={item.pinned ? 'unpin' : 'pin'} variant="outline" disabled={pending}>{item.pinned ? 'Unpin' : 'Pin'}</Button>
            <Button type="submit" name="action" value="archive" variant="outline" disabled={pending}>Archive</Button></>}
          {item.state === 'archived' && <Button type="submit" name="action" value="restore" variant="outline" disabled={pending}>Restore</Button>}
          {item.state !== 'withdrawn' && item.state !== 'suspended' && (
            <><label className="text-xs"><input type="checkbox" name="confirm" /> Confirm permanent withdrawal</label>
              <Button type="submit" name="action" value="withdraw" variant="outline" disabled={pending}>Withdraw</Button></>)}
        </form>
      </div>
      <div role="status" aria-live="polite" className="text-sm">{state.error && <span role="alert" className="text-red-600">{state.error}</span>}{state.notice}</div>
    </li>
  );
}

export function PublishingWorkspace({ items, tab, initial, defaultLocale, unavailable, capabilities }: { items: PublicationItem[]; tab: string; initial: EditorInitial | undefined; defaultLocale: (typeof locales)[number]; unavailable: boolean; capabilities: PublishingCapabilities }) {
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Official publishing</h1>
      <Composer key={initial?.handle ?? 'new'} initial={initial} defaultLocale={defaultLocale} capabilities={capabilities} />
      <section aria-labelledby="pubs-title" className="space-y-3">
        <h2 id="pubs-title" className="text-lg font-semibold">Your publications</h2>
        <nav aria-label="Publication lists" className="flex flex-wrap gap-3 text-sm">
          {TABS.map(([key, label]) => <Link key={key} className={`underline ${tab === key ? 'font-semibold' : ''}`} aria-current={tab === key ? 'page' : undefined} href={`${moderationPath}/publishing?tab=${key}`}>{label}</Link>)}
        </nav>
        {unavailable ? <p role="alert">Publications could not be loaded. Refresh to retry.</p>
          : items.length === 0 ? <p className="text-sm text-neutral-600">Nothing here yet.</p>
            : <ul className="space-y-3">{items.map((i) => <Row key={i.handle} item={i} />)}</ul>}
      </section>
    </div>
  );
}
