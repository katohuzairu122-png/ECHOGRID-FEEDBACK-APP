'use client';

import { useActionState, useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import {
  saveProfileAction, followAction, blockAction, createPostAction, likeAction, reshareAction, commentAction, reportAction,
  markReadAction, markAllReadAction, setNotificationPreferenceAction, shareJourneyAction, deleteCommentAction, withdrawPostAction, editPostAction, replacePostImageAction, removePostImageAction, type SocialState,
} from '@/lib/actions/community-social';
import { POST_KINDS, REPORT_REASONS } from '@/lib/community-social-constants';
import { PublisherIdentity } from '@/components/rich-content/publisher-identity';
import { FormatToolbar } from '@/components/rich-content/format-toolbar';
import { RichContent } from '@/components/rich-content/rich-content';
import styles from './social.module.css';

const INITIAL: SocialState = {};
type Act = (prev: SocialState, form: FormData) => Promise<SocialState>;

/** One submit-and-refresh form. Errors are shown as text, never by colour alone, and a failure is never silent. */
function useAct(action: Act) {
  const router = useRouter();
  const [state, run, pending] = useActionState(action, INITIAL);
  const seen = useRef<SocialState | null>(null);
  useEffect(() => { if (state.ok && seen.current !== state) { seen.current = state; router.refresh(); } }, [state, router]);
  return { state, run, pending };
}
function ErrorLine({ state }: { state: SocialState }) {
  const t = useTranslations('loyalty.customer.community.social');
  const policy = useTranslations('businessCommunity.posts.states');
  return state.error ? <span role="alert" className={styles.err}>{state.error === 'screening' ? policy('correction') : t(`errors.${state.error}`)}</span> : null;
}
function Hidden({ values }: { values: Record<string, string> }): ReactNode {
  return Object.entries(values).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />);
}

export function ProfileForm({ displayName, bio, discoverable }: { displayName: string; bio: string; discoverable: boolean }) {
  const t = useTranslations('loyalty.customer.community.social.profile');
  const { state, run, pending } = useAct(saveProfileAction);
  return (
    <form action={run} className={styles.panel}>
      <h2>{t('title')}</h2>
      <div className={styles.field}><label htmlFor="sp-name">{t('name')}</label><input id="sp-name" name="displayName" className={styles.input} maxLength={60} required defaultValue={displayName} /></div>
      <div className={styles.field}><label htmlFor="sp-bio">{t('bio')}</label><textarea id="sp-bio" name="bio" className={styles.textarea} maxLength={300} defaultValue={bio} /></div>
      <label className={styles.row}><input type="checkbox" name="discoverable" defaultChecked={discoverable} /> <span>{t('discoverable')}</span></label>
      <p className={styles.muted}>{t('privacy')}</p>
      <div className={styles.row}><button className={`${styles.button} ${styles.primary}`} disabled={pending}>{t('save')}</button>{state.ok ? <span role="status">{t('saved')}</span> : null}<ErrorLine state={state} /></div>
    </form>
  );
}

export function PersonActions({ id, name, following }: { id: string; name: string; following: boolean }) {
  const t = useTranslations('loyalty.customer.community.social.people');
  const f = useAct(followAction); const b = useAct(blockAction);
  return (
    <div className={styles.row}>
      <form action={f.run}><Hidden values={{ id, follow: following ? 'no' : 'yes' }} />
        <button className={styles.button} disabled={f.pending} aria-pressed={following} aria-label={following ? t('unfollowLabel', { name }) : t('followLabel', { name })}>{following ? t('following') : t('follow')}</button></form>
      <form action={b.run}><Hidden values={{ id, block: 'yes' }} />
        <button className={styles.button} disabled={b.pending} aria-label={t('blockLabel', { name })}>{t('block')}</button></form>
      <ErrorLine state={f.state} /><ErrorLine state={b.state} />
    </div>
  );
}

const POST_LOCALES = ['en', 'fr', 'es', 'ar'] as const;

export function ComposeForm({ locale, displayName }: { locale: string; displayName?: string | null }) {
  const t = useTranslations('loyalty.customer.community.social.compose');
  const te = useTranslations('loyalty.richEditor');
  const { state, run, pending } = useAct(createPostAction);
  const [body, setBody] = useState('');
  // PCC-OD-03 D-4: the author chooses the post language; the interface language is only the starting value.
  const tb = useTranslations('businessCommunity.posts');
  const policy = useTranslations('businessCommunity.posts.states');
  const [postLocale, setPostLocale] = useState(locale);
  const area = useRef<HTMLTextAreaElement>(null);
  const labels = { formatting: te('formatting'), heading: te('heading'), bold: te('bold'), italic: te('italic'), bullet: te('bullet'), numbered: te('numbered'), quote: te('quote'), link: te('link') };
  // A successful text creation is terminal for this form, even if the separate picture upload failed.
  if (state.handle) return (
    <section className={styles.panel} data-testid="customer-post-created">
      <p role="status">{state.error ? t('imageFailedPostSaved') : state.published ? policy('published') : policy('targetedBody')}</p>
      <ErrorLine state={state} />
      <Link className={styles.button} href="/loyalty/dashboard/community/people/mine">{t('mine')}</Link>
    </section>
  );
  return (
    <form action={run} className={styles.panel} encType="multipart/form-data">
      <h2>{t('title')}</h2>
      {displayName ? <PublisherIdentity kind="customer" name={displayName} roleLabel={te('identityCustomer')} publishingAs={te('publishingAs')} /> : null}
      <p className={styles.muted}>{tb('screening.title')}</p>
      <div className={styles.field}><label htmlFor="cp-kind">{t('kind')}</label>
        <select id="cp-kind" name="kind" className={styles.select} defaultValue="status">{POST_KINDS.map((k) => <option key={k} value={k}>{t(`kinds.${k}`)}</option>)}</select></div>
      <div className={styles.field}><label htmlFor="cp-body">{t('body')}</label><FormatToolbar area={area} value={body} onChange={setBody} labels={labels} />
        <textarea id="cp-body" name="body" lang={postLocale} dir={postLocale === 'ar' ? 'rtl' : 'ltr'} ref={area} value={body} onChange={(e) => setBody(e.target.value)} className={styles.textarea} maxLength={2000} required aria-describedby="cp-body-help" />
        <span id="cp-body-help" className={styles.muted}>{te('help')} {[...body].length}/2000</span></div>
      {body.trim() ? <div className={styles.field} data-testid="customer-post-preview"><RichContent body={body} /></div> : null}
      <div className={styles.field}><label htmlFor="cp-image">{t('image')}</label><input id="cp-image" name="image" type="file" accept="image/jpeg,image/png,image/webp" className={styles.input} /><span className={styles.muted}>{t('imageHelp')}</span></div>
      <div className={styles.field}><label htmlFor="cp-locale">{tb('composer.language')}</label>
        <select id="cp-locale" name="contentLocale" className={styles.select} value={postLocale} onChange={(e) => setPostLocale(e.target.value)}>{POST_LOCALES.map((l) => <option key={l} value={l}>{tb(`languages.${l}`)}</option>)}</select></div>
      <div className={styles.row}><button className={`${styles.button} ${styles.primary}`} disabled={pending}>{pending ? t('sending') : tb('states.ready')}</button>{state.ok ? <span role="status">{t('sent')}</span> : null}<ErrorLine state={state} /></div>
    </form>
  );
}

export function PostActions({ handle, liked, likeCount, commentCount, shareCount, shared = false, authorId, authorName }: {
  handle: string; liked: boolean; likeCount: number; commentCount: number; shareCount: number; shared?: boolean; authorId: string | null; authorName: string;
}) {
  const t = useTranslations('loyalty.customer.community.social.post');
  const like = useAct(likeAction); const share = useAct(reshareAction); const comment = useAct(commentAction); const report = useAct(reportAction); const block = useAct(blockAction);
  return (
    <div className={styles.stack}>
      <div className={styles.row}>
        <form action={like.run}><Hidden values={{ handle, like: liked ? 'no' : 'yes' }} /><button className={styles.button} aria-pressed={liked} disabled={like.pending}>{liked ? t('unlike') : t('like')} · {likeCount}</button></form>
        <form action={share.run}><Hidden values={{ handle, share: shared ? 'no' : 'yes' }} /><button className={styles.button} aria-pressed={shared} disabled={share.pending}>{shared ? t('unshare') : t('share')} · {shareCount}</button></form>
        <Link className={styles.button} href={`/loyalty/dashboard/community/feed/comments/${handle}`}>{t('viewComments')}</Link>
        <span className={styles.muted}>{t('comments', { count: commentCount })}</span>
        <ErrorLine state={like.state} /><ErrorLine state={share.state} />
      </div>
      <form action={comment.run} className={styles.row}>
        <Hidden values={{ handle }} />
        <label className="sr-only" htmlFor={`c-${handle}`}>{t('commentLabel')}</label>
        <input id={`c-${handle}`} name="body" className={styles.input} maxLength={1000} required placeholder={t('commentPlaceholder')} />
        <button className={styles.button} disabled={comment.pending}>{t('commentSend')}</button><ErrorLine state={comment.state} />
      </form>
      <details className={styles.details}>
        <summary>{t('more')}</summary>
        <form action={report.run} className={styles.row}>
          <Hidden values={{ handle }} />
          <label className="sr-only" htmlFor={`r-${handle}`}>{t('reportReason')}</label>
          <select id={`r-${handle}`} name="reasonCode" className={styles.select} defaultValue="spam_or_duplicate">{REPORT_REASONS.map((r) => <option key={r} value={r}>{t(`reasons.${r}`)}</option>)}</select>
          <button className={styles.button} disabled={report.pending}>{t('report')}</button>{report.state.ok ? <span role="status">{t('reported')}</span> : null}<ErrorLine state={report.state} />
        </form>
        {authorId ? <form action={block.run} className={styles.row}><Hidden values={{ id: authorId, block: 'yes' }} /><button className={styles.button} disabled={block.pending} aria-label={t('blockLabel', { name: authorName })}>{t('blockAuthor')}</button><ErrorLine state={block.state} /></form> : null}
      </details>
    </div>
  );
}

export function MarkReadButton({ id }: { id: string }) {
  const t = useTranslations('loyalty.customer.community.social.notifications');
  const { run, pending, state } = useAct(markReadAction);
  return <form action={run}><Hidden values={{ id }} /><button className={styles.button} disabled={pending}>{t('markRead')}</button><ErrorLine state={state} /></form>;
}
export function MarkAllReadButton() {
  const t = useTranslations('loyalty.customer.community.social.notifications');
  const { run, pending, state } = useAct(markAllReadAction);
  return <form action={run}><button className={styles.button} disabled={pending}>{t('markAllRead')}</button><ErrorLine state={state} /></form>;
}
export function PreferenceToggle({ kind, enabled, locked }: { kind: string; enabled: boolean; locked: boolean }) {
  const t = useTranslations('loyalty.customer.community.social.notifications');
  const { run, pending, state } = useAct(setNotificationPreferenceAction);
  if (locked) return <span className={styles.muted}>{t('alwaysOn')}</span>;
  return <form action={run}><Hidden values={{ kind, enabled: enabled ? 'no' : 'yes' }} /><button className={styles.button} aria-pressed={enabled} disabled={pending}>{enabled ? t('on') : t('off')}</button><ErrorLine state={state} /></form>;
}
export function JourneyToggle({ id, name, shared }: { id: string; name: string; shared: boolean }) {
  const t = useTranslations('loyalty.customer.community.social.journeys');
  const { run, pending, state } = useAct(shareJourneyAction);
  return <form action={run}><Hidden values={{ id, share: shared ? 'no' : 'yes' }} />
    <button className={styles.button} aria-pressed={shared} disabled={pending} aria-label={shared ? t('hideLabel', { name }) : t('showLabel', { name })}>{shared ? t('shared') : t('share')}</button><ErrorLine state={state} /></form>;
}

/** One-click undo for a follow or a block, from the Following and blocked page. */
export function ConnectionButton({ id, mode, name }: { id: string; mode: 'follow' | 'block'; name: string }) {
  const t = useTranslations('loyalty.customer.community.social.connections');
  const follow = useAct(followAction); const block = useAct(blockAction);
  const a = mode === 'follow' ? follow : block;
  return (
    <form action={a.run}><Hidden values={mode === 'follow' ? { id, follow: 'no' } : { id, block: 'no' }} />
      <button className={styles.button} disabled={a.pending} aria-label={`${mode === 'follow' ? t('unfollow') : t('unblock')}: ${name}`}>{mode === 'follow' ? t('unfollow') : t('unblock')}</button><ErrorLine state={a.state} /></form>
  );
}

/** Pictures remain post-scoped and every replacement enters the existing moderation queue. */
export function OwnPostImageControls({ handle, media }: { handle: string; media?: { handle: string; state: 'pending' | 'approved' } | undefined }) {
  const t = useTranslations('loyalty.customer.community.social');
  const common = useTranslations('common.actions');
  const copy = useTranslations('businessCommunity.posts.composer');
  const put = useAct(replacePostImageAction);
  const remove = useAct(removePostImageAction);
  const busy = put.pending || remove.pending;
  return (
    <section className={styles.stack} aria-label={t('compose.image')}>
      {media && (
        <div className={styles.field}>
          <img src={`/api/community-media/${media.handle}`} alt={copy('imageAlt')} loading="lazy" className={styles.media} />
          <p className={styles.muted}>{media.state === 'approved' ? t('notifications.kinds.moderation_outcome', { subject: 'media', outcome: 'approved' }) : t('mine.states.pending')}</p>
        </div>
      )}
      <form action={put.run} className={styles.field}>
        <Hidden values={{ handle }} />
        <label htmlFor={`own-image-${handle}`}>{media ? copy('imageReplace') : t('compose.image')}</label>
        <input id={`own-image-${handle}`} name="image" type="file" accept="image/jpeg,image/png,image/webp" required disabled={busy} className={styles.input} />
        <span className={styles.muted}>{t('compose.imageHelp')}</span>
        <button className={styles.button} disabled={busy}>{common('save')}</button>
        <ErrorLine state={put.state} />
      </form>
      {media && <form action={remove.run}><Hidden values={{ handle }} />
        <button className={styles.button} disabled={busy}>{copy('imageRemove')}</button><ErrorLine state={remove.state} />
      </form>}
    </section>
  );
}

/** E-5: edit an own post while the server-stated window is open. The remaining time is informational; the server decides and a closed window is explained. */
export function EditOwnPost({ handle, body, editableUntil }: { handle: string; body: string; editableUntil: string }) {
  const t = useTranslations('loyalty.customer.community.social.mine');
  const format = useFormatter();
  const [open, setOpen] = useState(false);
  const { run, pending, state } = useAct(editPostAction);
  const until = new Date(editableUntil);
  const [now] = useState(() => new Date());
  const expired = until.getTime() <= now.getTime() || state.error === 'closed';
  if (expired && !open && state.error !== 'closed') return null;
  return (
    <div>
      {!open ? <button type="button" className={styles.button} onClick={() => setOpen(true)}>{t('edit')}</button> : null}
      {open ? (
        <form action={run} className={styles.stack}>
          <Hidden values={{ handle }} />
          <label htmlFor={`edit-${handle}`}>{t('editLabel')}</label>
          <textarea id={`edit-${handle}`} name="body" defaultValue={body} maxLength={2000} required rows={4} className={styles.textarea} />
          <p className={styles.muted} data-testid="edit-countdown">
            {expired ? t('editClosed') : <>{t('editCloses')}: <time dateTime={editableUntil}>{format.dateTime(until, { dateStyle: 'medium', timeStyle: 'short' })}</time> ({format.relativeTime(until, now)})</>}
          </p>
          <button className={styles.button} disabled={pending || expired}>{t('editSave')}</button>
          {state.ok ? <span role="status">{t('editSaved')}</span> : null}
          <ErrorLine state={state} />
        </form>
      ) : null}
    </div>
  );
}

export function WithdrawPostButton({ handle }: { handle: string }) {
  const t = useTranslations('loyalty.customer.community.social.mine');
  const { run, pending, state } = useAct(withdrawPostAction);
  return <form action={run}><Hidden values={{ handle }} /><button className={styles.button} disabled={pending}>{t('withdraw')}</button><ErrorLine state={state} /></form>;
}

/** Comment actions: the author may delete their own comment; anyone else may report it (never both, never their own). */
export function CommentActions({ post, handle, mine }: { post: string; handle: string; mine: boolean }) {
  const t = useTranslations('loyalty.customer.community.social');
  const del = useAct(deleteCommentAction); const report = useAct(reportAction);
  if (mine) return <form action={del.run}><Hidden values={{ post, handle }} /><button className={styles.button} disabled={del.pending}>{t('comments.delete')}</button><ErrorLine state={del.state} /></form>;
  return (
    <details className={styles.details}>
      <summary>{t('post.more')}</summary>
      <form action={report.run} className={styles.row}>
        <Hidden values={{ handle, kind: 'comment' }} />
        <label className="sr-only" htmlFor={`rc-${handle}`}>{t('post.reportReason')}</label>
        <select id={`rc-${handle}`} name="reasonCode" className={styles.select} defaultValue="spam_or_duplicate">{REPORT_REASONS.map((r) => <option key={r} value={r}>{t(`post.reasons.${r}`)}</option>)}</select>
        <button className={styles.button} disabled={report.pending}>{t('post.report')}</button>{report.state.ok ? <span role="status">{t('post.reported')}</span> : null}<ErrorLine state={report.state} />
      </form>
    </details>
  );
}

/** The comment box on the Comments page: the same server action as the feed. */
export function CommentForm({ handle }: { handle: string }) {
  const t = useTranslations('loyalty.customer.community.social.post');
  const comment = useAct(commentAction);
  return (
    <form action={comment.run} className={styles.row}>
      <Hidden values={{ handle }} />
      <label className="sr-only" htmlFor={`cf-${handle}`}>{t('commentLabel')}</label>
      <input id={`cf-${handle}`} name="body" className={styles.input} maxLength={1000} required placeholder={t('commentPlaceholder')} />
      <button className={styles.button} disabled={comment.pending}>{t('commentSend')}</button><ErrorLine state={comment.state} />
    </form>
  );
}
