'use client';

import { LegalContextLink } from '@/components/legal-center/legal-context-link';
import { useActionState, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { archivePostAction, restorePostAction, savePostAction, submitPostAction, uploadPostImageAction, loadPostImageLibraryAction, type PostImageLibrary, type PostFormState, type PostImageState } from '@/lib/actions/business-posts';
import type { BusinessPost, PostStage } from '@/lib/business-posts';
import { publicationView, type PublicationView } from '@/lib/community-publication-view';
import { PublisherIdentity } from '@/components/rich-content/publisher-identity';
import { FormatToolbar } from '@/components/rich-content/format-toolbar';
import { BUSINESS_POST_CATEGORIES } from '@echo-grid-feedback/shared-types';
import { CATEGORY_ICON } from '@/components/rich-content/category-icons';
import { RichContent } from '@/components/rich-content/rich-content';
import { GuidedProgress, useGuidedFlow } from '@/components/guided-flow';
import { CommunityRulesChecklist } from './community-rules-checklist';

const LOCALES = ['en', 'fr', 'es', 'ar'] as const;
const EMPTY: PostFormState = {};
const MAX = 2000;
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const IMAGE_MAX_BYTES = 3 * 1024 * 1024;
const imageSrc = (id: string) => `/dashboard/community/posts/image/${id}`;

/** Which post stages a business can still act on. The server re-checks every one of these; this only decides what to offer. */
const CAN_EDIT: readonly PostStage[] = ['draft', 'rejected', 'live', 'archived'];
const CAN_SUBMIT: readonly PostStage[] = ['draft'];
const CAN_ARCHIVE: readonly PostStage[] = ['draft', 'rejected', 'awaiting_review', 'live', 'suspended'];

/**
 * OPS-COR-01B: the 24-hour editing period, counted from the ORIGINAL publication time (an edit never restarts it). The deadline comes from the server;
 * this only counts down to it and refreshes the page when it passes. The API refuses late edits whatever this shows.
 */
export function EditWindowNote({ post }: { post: BusinessPost }) {
  const t = useTranslations('dashboard.communityPosts');
  const router = useRouter();
  const deadline = post.editableUntil ? Date.parse(post.editableUntil) : NaN;
  const [left, setLeft] = useState(post.editRemainingSeconds);
  useEffect(() => {
    if (Number.isNaN(deadline)) return;
    const tick = () => setLeft(Math.max(0, Math.floor((deadline - Date.now()) / 1000)));
    tick();
    const id = setInterval(() => { tick(); if (deadline <= Date.now()) { clearInterval(id); router.refresh(); } }, 30_000);
    return () => clearInterval(id);
  }, [deadline, router]);
  if (!post.editableUntil || post.stage === 'rejected' || post.stage === 'draft') return null;
  return left > 0
    ? <p className="mt-2 text-xs text-neutral-700" data-testid="edit-window" data-open="true">{t('editRemaining', { hours: Math.floor(left / 3600), minutes: Math.floor((left % 3600) / 60) })}</p>
    : <p className="mt-2 text-xs text-neutral-700" data-testid="edit-window" data-open="false">{t('editClosedNote')}</p>;
}

const POST_STEPS = ['write', 'preview', 'send'] as const;

export function PostComposer({ editing, onDone, defaultLocale, businessName, identity }: { editing: BusinessPost | null; onDone: (submitted?: boolean) => void; defaultLocale: string; businessName?: string; identity?: { logoUrl: string | null; verified: boolean } }) {
  const t = useTranslations('businessCommunity.posts');
  const tp = useTranslations('dashboard.communityPosts');
  const router = useRouter();
  const [state, action, pending] = useActionState(savePostAction, EMPTY);
  const te = useTranslations('loyalty.richEditor');
  const area = useRef<HTMLTextAreaElement>(null);
  const labels = { formatting: te('formatting'), heading: te('heading'), bold: te('bold'), italic: te('italic'), bullet: te('bullet'), numbered: te('numbered'), quote: te('quote'), link: te('link') };
  const [title, setTitle] = useState(editing?.title ?? '');
  const [category, setCategory] = useState(editing?.category ?? '');
  const [body, setBody] = useState(editing?.body ?? '');
  // Link and language are controlled so the live rules check sees the same values the form will submit.
  const [link, setLink] = useState(editing?.linkUrl ?? '');
  const [locale, setLocale] = useState(editing?.contentLocale ?? defaultLocale);
  // After a refused submission the draft already exists: keep editing THAT draft instead of creating a second one.
  const savedHandle = state.handle ?? editing?.handle ?? '';
  const handled = useRef<PostFormState | null>(null);
  // Which button was pressed: only an accepted "Save and submit for review" opens the confirmation.
  const intent = useRef<'draft' | 'submit'>('draft');
  const [imageId, setImageId] = useState<string | null>(editing?.imageAssetId ?? null);
  const [imageError, setImageError] = useState<NonNullable<PostImageState['error']> | null>(null);
  const [uploading, setUploading] = useState(false);
  const assets = useTranslations('loyalty.cardDesigner.assets');
  const common = useTranslations('common.actions');
  const [library, setLibrary] = useState<PostImageLibrary | null>(null);
  const [libraryLoading, setLibraryLoading] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  // GUIDED-UX-01F: write, preview, then save or submit. Every field stays mounted (hidden) so the one form still submits every value.
  const tb = useTranslations('dashboard.surveys.builder');
  const flow = useGuidedFlow({ steps: POST_STEPS, issueCount: (id) => (id === 'write' && !body.trim() ? 1 : 0) });
  const show = (id: (typeof POST_STEPS)[number]) => flow.stepId === id;
  const stepLabels = [te('createPost'), tp('previewTitle'), t('composer.saveAndSubmit')];
  async function openLibrary() {
    setLibraryOpen(true);
    setLibraryLoading(true);
    setLibrary(null);
    try { setLibrary(await loadPostImageLibraryAction()); }
    catch { setLibrary({ state: 'unavailable' }); }
    finally { setLibraryLoading(false); }
  }
  async function chooseImage(file: File | undefined) {
    if (!file) return;
    setImageError(null);
    if (!IMAGE_TYPES.includes(file.type) || file.size === 0 || file.size > IMAGE_MAX_BYTES) { setImageError('image'); return; }
    setUploading(true);
    try {
      const body = new FormData();
      body.set('file', file);
      const result = await uploadPostImageAction(body);
      if (result.assetId) { setImageId(result.assetId); setLibrary(null); setLibraryOpen(false); } else setImageError(result.error ?? 'failed');
    } catch {
      setImageError('failed');
    } finally {
      setUploading(false);
    }
  }
  useEffect(() => {
    if (state.ok && handled.current !== state) {
      handled.current = state;
      router.refresh();
      onDone(intent.current === 'submit');
    }
  }, [state, router, onDone]);
  return (
    <form action={action} className="space-y-3" aria-labelledby="post-composer-title" data-testid="post-composer">
      <h3 id="post-composer-title" className="text-sm font-semibold">{editing ? t('composer.editTitle') : te('createPost')}</h3>
      {businessName ? <PublisherIdentity kind="business" name={businessName} roleLabel={te('identityBusiness')} publishingAs={te('publishingAs')} business={{ logoUrl: identity?.logoUrl ?? null, verified: identity?.verified === true, logoAlt: te('logoAlt', { name: businessName }), verifiedLabel: te('verified'), verifiedHint: te('verifiedHint') }} /> : null}
      <GuidedProgress steps={POST_STEPS.map((id, i) => ({ id, label: stepLabels[i] ?? id }))} currentId={flow.stepId} label={tb('stepsLabel')} statusText={`${flow.index + 1}/${flow.count}`} completed={flow.completed} />
      {savedHandle ? <input type="hidden" name="handle" value={savedHandle} /> : null}
      <div hidden={!show('write')} className="space-y-3">
      <p className="text-xs text-neutral-600">{te('businessRules')}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor="post-category">{te('category')}</Label>
          <Select id="post-category" name="category" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">{te('categoryNone')}</option>
            {BUSINESS_POST_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_ICON[c]} {te(`categories.${c}`)}</option>)}
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="post-title">{te('title')}</Label>
          <Input id="post-title" name="title" maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
      </div>
      <div className="space-y-1">
        <Label htmlFor="post-body">{t('composer.body')}</Label>
        <FormatToolbar area={area} value={body} onChange={setBody} labels={labels} />
        <Textarea
          ref={area} id="post-body" name="body" required maxLength={MAX} rows={5} value={body} onChange={(e) => setBody(e.target.value)}
          aria-describedby="post-body-help" aria-invalid={state.error === 'invalid' ? true : undefined}
        />
        <p id="post-body-help" className="text-xs text-neutral-600">{te('help')} <span aria-live="polite">{[...body].length}/{MAX}</span></p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor="post-link">{t('composer.link')}</Label>
          <Input id="post-link" name="linkUrl" type="url" inputMode="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" />
        </div>
        <div className="space-y-1">
          <Label htmlFor="post-locale">{t('composer.language')}</Label>
          <Select id="post-locale" name="contentLocale" value={locale} onChange={(e) => setLocale(e.target.value)}>
            {LOCALES.map((l) => <option key={l} value={l}>{t(`languages.${l}`)}</option>)}
          </Select>
        </div>
      </div>
      <div className="space-y-2" data-testid="post-image-field">
        <Label htmlFor="post-image">{t('composer.image')}</Label>
        {imageId ? <input type="hidden" name="imageAssetId" value={imageId} /> : null}
        {imageId ? (
          <img src={imageSrc(imageId)} alt={t('composer.imageAlt')} className="max-h-48 rounded-md border border-neutral-200" data-testid="post-image-preview" />
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <input
            id="post-image" type="file" accept={IMAGE_TYPES.join(',')} disabled={uploading || pending} aria-describedby="post-image-help"
            onChange={(e) => { void chooseImage(e.target.files?.[0]); e.target.value = ''; }}
          />
          {imageId ? <Button type="button" size="sm" variant="outline" onClick={() => { setImageId(null); setImageError(null); }}>{t('composer.imageRemove')}</Button> : null}
          {uploading ? <span role="status" className="text-xs text-neutral-600">{t('composer.imageUploading')}</span> : null}
        </div>
        <div className="rounded-lg border border-neutral-200 p-3">
          <Button type="button" size="sm" variant="outline" disabled={uploading || pending || libraryLoading}
            aria-expanded={libraryOpen} aria-controls="post-image-library"
            onClick={() => { if (libraryOpen) setLibraryOpen(false); else void openLibrary(); }}>
            {assets('title')}
          </Button>
          {libraryOpen && (
            <div id="post-image-library" className="mt-3 space-y-2">
              {libraryLoading ? <p role="status" className="text-xs">{common('loading')}</p> :
                library?.state === 'unavailable' ? (
                  <div className="space-y-2"><p role="status" className="text-xs">{t('errors.imageUnavailable')}</p>
                    <Button type="button" size="sm" variant="outline" disabled={uploading || pending} onClick={() => { void openLibrary(); }}>{common('retry')}</Button>
                  </div>
                ) : library?.state === 'ready' && (
                  library.images.length === 0 ? <p className="text-xs">{assets('none')}</p> :
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label={assets('title')}>
                      {library.images.map((image) => (
                        <button key={image.id} type="button" disabled={uploading || pending}
                          aria-pressed={imageId === image.id}
                          aria-label={assets('option', { kind: t('composer.image'), width: image.width, height: image.height })}
                          className="overflow-hidden rounded-lg border border-neutral-300 p-1 aria-pressed:border-brand-600 aria-pressed:ring-2 aria-pressed:ring-brand-600"
                          onClick={() => { setImageId(image.id); setImageError(null); setLibraryOpen(false); }}>
                          <img src={imageSrc(image.id)} alt="" loading="lazy" className="aspect-square w-full rounded object-cover" />
                          <span className="block py-1 text-xs">{image.width}×{image.height}</span>
                        </button>
                      ))}
                    </div>
                )}
            </div>
          )}
        </div>
        <p id="post-image-help" className="text-xs text-neutral-600">{t('composer.imageHelp')}</p>
        {imageError ? <p role="alert" className="text-sm text-danger">{t(`errors.${imageError}`)}</p> : null}
      </div>
      {flow.showErrors && show('write') ? <p role="alert" className="text-sm text-danger">{tp('previewEmpty')}</p> : null}
      </div>
      <section hidden={!show('preview')} aria-labelledby="post-preview-title" className="rounded-md border border-dashed border-neutral-300 p-3" data-testid="post-preview">
        <h4 id="post-preview-title" className="text-xs font-semibold uppercase tracking-wide text-neutral-600">{tp('previewTitle')}</h4>
        {body.trim() || imageId ? (
          <div className="mt-2 space-y-2">
            <div className="space-y-2 text-sm" dir="auto" data-testid="post-preview-rich">
              {category ? <p className="text-xs font-medium"><span aria-hidden="true">{CATEGORY_ICON[category as keyof typeof CATEGORY_ICON]} </span>{te(`categories.${category as 'product'}`)}</p> : null}
              {title.trim() ? <h4 className="text-lg font-semibold">{title}</h4> : null}
              <RichContent body={body} />
            </div>
            {imageId ? <img src={imageSrc(imageId)} alt="" className="max-h-40 rounded-md border border-neutral-200" /> : null}
            {link.trim() ? <p className="break-all text-xs text-neutral-600" dir="ltr">{link}</p> : null}
          </div>
        ) : <p className="mt-2 text-xs text-neutral-600">{tp('previewEmpty')}</p>}
        <p className="mt-2 text-xs text-neutral-600">{tp('previewNote')}</p>
      </section>
      <div hidden={!show('send')} className="space-y-3">
      <CommunityRulesChecklist title={title} body={body} linkUrl={link} contentLocale={locale} imageAssetId={imageId} maxChars={MAX} />
      {state.error ? <PostError error={state.error} /> : null}
      {state.saved ? <p role="status" className="text-sm text-neutral-700">{t('composer.savedNotSubmitted')}</p> : null}
      <p className="text-xs text-neutral-600">{t('composer.submitNote')}</p>
      <LegalContextLink target="communityStandards" />
      </div>
      <div className="flex flex-wrap gap-2">
        {!flow.isFirst ? <Button type="button" variant="outline" onClick={flow.back} data-testid="post-back">{tb('back')}</Button> : null}
        {!flow.isLast ? <Button type="button" onClick={() => { flow.next(); }} data-testid="post-next">{tb('next')}</Button> : null}
        <Button type="submit" name="intent" value="draft" variant="outline" disabled={pending || uploading} onClick={() => { intent.current = 'draft'; }}>{pending ? t('composer.saving') : t('composer.save')}</Button>
        {flow.isLast ? <Button type="submit" name="intent" value="submit" disabled={pending || uploading} data-testid="post-save-submit" onClick={() => { intent.current = 'submit'; }}>{t('composer.saveAndSubmit')}</Button> : null}
        <Button type="button" variant="outline" onClick={() => onDone()}>{t('composer.cancel')}</Button>
      </div>
    </form>
  );
}

/** Server refusals. A correction or an unavailable service has its own state copy; every other code uses the existing error messages. */
export function PostError({ error, compact }: { error: NonNullable<PostFormState['error']>; compact?: boolean }) {
  const t = useTranslations('businessCommunity.posts');
  const tp = useTranslations('dashboard.communityPosts');
  const text = error === 'correction' ? t('states.correction') : error === 'unavailable' ? t('states.unavailable') : error === 'editClosed' ? tp('editClosed') : t(`errors.${error}`);
  return <p role="alert" className={compact ? 'text-xs text-danger' : 'text-sm text-danger'} data-testid="post-error" data-error={error}>{text}</p>;
}

/** The server's publication decision for one post, in plain language. It is read from the API; nothing here decides or publishes. */
export function PublicationNotice({ view }: { view: PublicationView }) {
  const t = useTranslations('businessCommunity.posts');
  if (view.kind === 'none') return null;
  if (view.kind === 'standard') return <p className="mt-2 text-xs text-neutral-600">{t('awaitingNote')}</p>;
  if (view.kind === 'published') {
    return <p role="status" className="mt-2 text-sm text-success" data-testid="publication-state" data-state="published">{t('states.published')}</p>;
  }
  if (view.kind === 'terms') {
    return <p role="status" className="mt-2 text-sm text-neutral-800" data-testid="publication-state" data-state="terms">{t('states.terms')}</p>;
  }
  return (
    <div role="status" className="mt-2 rounded-md border border-neutral-200 p-2 text-sm" data-testid="publication-state" data-state="targeted">
      <p className="font-medium">{t('states.targetedTitle')}</p>
      <p className="text-xs text-neutral-700">{t('states.targetedBody')}</p>
      <ul className="mt-1 list-disc ps-5 text-xs text-neutral-700">
        {view.groups.map((g) => <li key={g}>{t(`states.groups.${g}`)}</li>)}
        {view.terms ? <li>{t('states.terms')}</li> : null}
      </ul>
    </div>
  );
}

function PostAction({ handle, action, label, variant, onSuccess }: { handle: string; action: typeof submitPostAction; label: string; variant: 'primary' | 'outline'; onSuccess?: () => void }) {
  const router = useRouter();
  const [state, run, pending] = useActionState(action, EMPTY);
  const handled = useRef<PostFormState | null>(null);
  useEffect(() => {
    if (state.ok && handled.current !== state) { handled.current = state; router.refresh(); onSuccess?.(); }
  }, [state, router, onSuccess]);
  return (
    <form action={run} className="inline-flex flex-col gap-1">
      <input type="hidden" name="handle" value={handle} />
      <Button type="submit" size="sm" variant={variant} disabled={pending}>{label}</Button>
      {state.error ? <PostError error={state.error} compact /> : null}
    </form>
  );
}

const STAGE_VARIANT: Record<PostStage, 'neutral' | 'success' | 'warning' | 'danger'> = {
  draft: 'neutral', awaiting_review: 'warning', rejected: 'danger', live: 'success', suspended: 'danger', archived: 'neutral',
};

export function PostsManager({ posts, writable, defaultLocale, formatDate, businessName, identity }: {
  posts: BusinessPost[]; writable: boolean; defaultLocale: string; formatDate: Record<string, string>; businessName?: string; identity?: { logoUrl: string | null; verified: boolean };
}) {
  const t = useTranslations('businessCommunity.posts');
  const te = useTranslations('loyalty.richEditor');
  const tp = useTranslations('dashboard.communityPosts');
  const [composer, setComposer] = useState<{ editing: BusinessPost | null } | null>(null);
  const [sent, setSent] = useState(false);
  const tc = useTranslations('common');
  const close = (submitted?: boolean) => { setComposer(null); if (submitted === true) setSent(true); };
  const markSent = () => setSent(true);
  const groups: { key: 'drafts' | 'review' | 'live' | 'rejected' | 'suspended' | 'archived'; stages: PostStage[] }[] = [
    { key: 'drafts', stages: ['draft'] }, { key: 'review', stages: ['awaiting_review'] }, { key: 'live', stages: ['live'] },
    { key: 'rejected', stages: ['rejected'] }, { key: 'suspended', stages: ['suspended'] }, { key: 'archived', stages: ['archived'] },
  ];
  return (
    <div className="space-y-5" data-testid="community-posts">
      <Dialog open={sent} onOpenChange={setSent}>
        <DialogContent data-testid="post-sent-dialog">
          <DialogTitle>{t('stages.awaiting_review')}</DialogTitle>
          <DialogDescription>{t('awaitingNote')}</DialogDescription>
          <div className="mt-4 flex justify-end">
            <DialogClose render={<Button type="button" />}>{tc('actions.close')}</DialogClose>
          </div>
        </DialogContent>
      </Dialog>
      {writable ? (
        composer ? (
          <PostComposer editing={composer.editing} onDone={close} defaultLocale={defaultLocale} {...(businessName ? { businessName } : {})} {...(identity ? { identity } : {})} key={composer.editing?.handle ?? 'new'} />
        ) : (
          <Button type="button" onClick={() => setComposer({ editing: null })}>{t('composer.new')}</Button>
        )
      ) : null}
      {posts.length === 0 ? <p className="text-sm text-neutral-600" data-testid="community-posts-empty">{t('empty')}</p> : null}
      {groups.map(({ key, stages }) => {
        const rows = posts.filter((p) => stages.includes(p.stage));
        if (rows.length === 0) return null;
        return (
          <section key={key} aria-labelledby={`posts-${key}`} className="space-y-2">
            <h3 id={`posts-${key}`} className="text-sm font-semibold">{key === 'live' ? tp('groupPublished') : t(`groups.${key}`)} <span className="text-neutral-500">({rows.length})</span></h3>
            <ul className="space-y-2">
              {rows.map((post) => (
                <li key={post.handle} id={`post-${post.handle}`} className="rounded-md border border-neutral-200 p-3" data-testid="community-post" data-stage={post.stage}>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={STAGE_VARIANT[post.stage]}>{t(`stages.${post.stage}`)}</Badge>
                    <span className="text-xs text-neutral-600">{t(`languages.${post.contentLocale as 'en'}`)} · {formatDate[post.handle] ?? ''}</span>
                  </div>
                  {post.category ? <p className="mt-2 text-xs font-medium" data-testid="post-category"><span aria-hidden="true">{CATEGORY_ICON[post.category as keyof typeof CATEGORY_ICON]} </span>{te(`categories.${post.category as 'product'}`)}</p> : null}
                  {post.title ? <h4 className="mt-1 text-base font-semibold" dir="auto">{post.title}</h4> : null}
                  <div className="mt-2 space-y-2 text-sm" dir="auto"><RichContent body={post.body} /></div>
                  {post.imageAssetId ? (
                    <img src={imageSrc(post.imageAssetId)} alt={t('composer.imageAlt')} loading="lazy" className="mt-2 max-h-40 rounded-md border border-neutral-200" />
                  ) : null}
                  {post.linkUrl ? <p className="mt-1 break-all text-xs text-neutral-600" dir="ltr">{post.linkUrl}</p> : null}
                  {post.stage === 'rejected' && post.reasonCode ? (
                    <p className="mt-2 text-sm text-danger">{t('rejectedBecause', { reason: t(`reasons.${post.reasonCode as 'spam_or_duplicate'}`) })}</p>
                  ) : null}
                  <EditWindowNote post={post} />
                  {post.stage === 'awaiting_review' || post.stage === 'live' ? <PublicationNotice view={post.stage === 'awaiting_review' && !post.publication ? { kind: 'standard' } : publicationView(post.stage, post.publication)} /> : null}
                  {writable ? (
                    <div className="mt-3 flex flex-wrap items-start gap-2">
                      {CAN_EDIT.includes(post.stage) && post.editable ? (
                        <Button type="button" size="sm" variant="outline" onClick={() => setComposer({ editing: post })}>{t('actions.edit')}</Button>
                      ) : null}
                      {CAN_SUBMIT.includes(post.stage) ? <PostAction handle={post.handle} action={submitPostAction} label={t('actions.submit')} variant="primary" onSuccess={markSent} /> : null}
                      {post.canRestore ? <PostAction handle={post.handle} action={restorePostAction} label={tp('restore')} variant="primary" /> : null}
                      {CAN_ARCHIVE.includes(post.stage) ? <PostAction handle={post.handle} action={archivePostAction} label={t('actions.archive')} variant="outline" /> : null}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
