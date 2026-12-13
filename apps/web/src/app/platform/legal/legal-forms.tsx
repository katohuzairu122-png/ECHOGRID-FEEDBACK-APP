'use client';

import { useActionState, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui';
import { LegalTextBlocks } from '@/components/legal-center/legal-text-blocks';
import { parseLegalText } from '@/lib/legal/legal-center';
import {
  LEGAL_ADMIN_LOCALES, LEGAL_MAX_BODY_CHARS, LEGAL_REVIEW_REFERENCE_MAX, composeReviewReference, isCalendarDate, isDirty, validateDraft,
  type LegalAdminVersion, type LegalTranslationStatus,
} from '@/lib/legal/legal-admin';
import {
  approveAction, createDraftAction, publishAction, returnAction, saveDraftAction, submitAction, translationStatusAction, type LegalActionResult,
} from './actions';

const LANGUAGE: Record<string, string> = { en: 'English', fr: 'Français', es: 'Español', ar: 'العربية' };
const control = 'mt-1 w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600';
const labelCls = 'block text-sm font-medium text-neutral-800';

function Status({ state }: Readonly<{ state: LegalActionResult }>) {
  if (state.error) return <p role="alert" className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900">{state.error}</p>;
  if (state.notice) return <p role="status" className="rounded-md border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">{state.notice}</p>;
  return null;
}
function Panel({ title, children, id }: Readonly<{ title: string; children: ReactNode; id: string }>) {
  return (
    <section aria-labelledby={id} className="space-y-3 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm sm:p-5">
      <h2 id={id} className="text-base font-semibold text-neutral-950">{title}</h2>
      {children}
    </section>
  );
}
const LanguageOptions = () => <>{LEGAL_ADMIN_LOCALES.map((l) => <option key={l} value={l}>{LANGUAGE[l]} ({l})</option>)}</>;

/** Starts a new draft for one fixed document, language and jurisdiction. Nothing is published by creating a draft. */
export function CreateDraftForm({ slug, documentTitle }: Readonly<{ slug: string; documentTitle: string }>) {
  const ui = useTranslations('platform.legalAdmin');
  const [state, action, pending] = useActionState(createDraftAction, {});
  return (
    <form action={action} className="space-y-4" aria-label={`Create a draft of ${documentTitle}`}>
      <input type="hidden" name="slug" value={slug} />
      <div className="grid gap-4 sm:grid-cols-3">
        <label className={labelCls}>{ui('language')}<select name="locale" defaultValue="en" className={control}><LanguageOptions /></select></label>
        <label className={labelCls}>{ui('jurisdiction')}<input name="jurisdiction" defaultValue="GLOBAL" maxLength={6} className={control} aria-describedby="jur-help" />
          <span id="jur-help" className="mt-1 block text-xs text-neutral-600">GLOBAL or a region code such as GB, US-CA.</span></label>
        <label className={labelCls}>{ui('governingLanguage')}<select name="governingLocale" defaultValue="en" className={control}><option value="">{ui('notSet')}</option><LanguageOptions /></select></label>
      </div>
      <label className={labelCls}>{ui('title')}<input name="title" required maxLength={200} className={control} /></label>
      <label className={labelCls}>{ui('plainText')}<textarea name="body" required rows={8} maxLength={LEGAL_MAX_BODY_CHARS} className={`${control} font-mono`} />
        <span className="mt-1 block text-xs text-neutral-600"># Heading, ## Subheading, - list item; blank line between paragraphs. HTML is never interpreted.</span></label>
      <Status state={state} />
      <Button type="submit" disabled={pending}>{pending ? ui('creating') : ui('createDraft')}</Button>
    </form>
  );
}

/** Editor + live preview for the author's draft, with validation messages and unsaved-change protection. */
export function DraftEditor({ version }: Readonly<{ version: LegalAdminVersion }>) {
  const ui = useTranslations('platform.legalAdmin');
  const [state, action, pending] = useActionState(saveDraftAction, {});
  const saved = useMemo(() => ({ title: version.title, body: version.body, governing: version.governingLocale ?? '' }), [version.title, version.body, version.governingLocale]);
  const [title, setTitle] = useState(saved.title);
  const [body, setBody] = useState(saved.body);
  const [governing, setGoverning] = useState(saved.governing);
  const dirty = isDirty(saved, { title, body, governing });
  const problems = validateDraft({ title, body });
  const { blocks } = useMemo(() => parseLegalText(body), [body]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <form action={action} className="space-y-4" aria-label={ui('editDraft')}>
        <input type="hidden" name="id" value={version.id} />
        <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
          <div className="flex gap-2"><dt className="font-medium text-neutral-600">Version:</dt><dd>{version.versionNo}</dd></div>
          <div className="flex gap-2"><dt className="font-medium text-neutral-600">Language:</dt><dd>{LANGUAGE[version.locale]} ({version.locale})</dd></div>
          <div className="flex gap-2"><dt className="font-medium text-neutral-600">Jurisdiction:</dt><dd>{version.jurisdiction}</dd></div>
          <div className="flex gap-2"><dt className="font-medium text-neutral-600">Effective date:</dt><dd>Set at publication</dd></div>
        </dl>
        <label className={labelCls}>{ui('title')}<input name="title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} className={control} /></label>
        <label className={labelCls}>{ui('governingLanguage')}
          <select name="governingLocale" value={governing} onChange={(e) => setGoverning(e.target.value)} className={control}><option value="">{ui('notSet')}</option><LanguageOptions /></select></label>
        <label className={labelCls}>{ui('plainText')}
          <textarea name="body" value={body} onChange={(e) => setBody(e.target.value)} rows={18} className={`${control} font-mono`} dir={version.locale === 'ar' ? 'rtl' : 'ltr'} lang={version.locale} /></label>
        <p className="text-xs text-neutral-600">{body.length.toLocaleString('en-US')} / {LEGAL_MAX_BODY_CHARS.toLocaleString('en-US')} characters</p>
        {problems.length > 0 ? <ul role="alert" className="list-disc ps-8 rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900">{problems.map((p) => <li key={p}>{p}</li>)}</ul> : null}
        <p className="text-xs text-neutral-600">Last saved {version.updatedAt.replace('T', ' ').slice(0, 19)} UTC</p>
        {dirty ? <p role="status" className="rounded-md border border-amber-400 bg-amber-50 p-2 text-sm font-medium text-amber-900">{ui('unsaved')}</p> : null}
        <Status state={state} />
        <Button type="submit" disabled={pending || problems.length > 0 || !dirty}>{pending ? ui('saving') : ui('saveDraft')}</Button>
      </form>
      <section aria-labelledby="preview-title" className="space-y-3">
        <h2 id="preview-title" className="text-base font-semibold text-neutral-950">{ui('preview')}</h2>
        <p role="note" className="rounded-md border-2 border-amber-500 bg-amber-50 p-3 text-sm font-semibold text-amber-900">
          UNPUBLISHED DRAFT — not visible to the public and not legally effective. Not reviewed by independent legal counsel.
        </p>
        <article className="rounded-xl border border-dashed border-neutral-400 bg-white p-4 sm:p-5">
          <h3 className="text-xl font-bold text-neutral-950">{title || ui('untitled')}</h3>
          <div lang={version.locale} dir={version.locale === 'ar' ? 'rtl' : 'ltr'} className="mt-4 max-w-[72ch] space-y-4 text-base leading-7 text-neutral-800">
            {body.trim() ? <LegalTextBlocks blocks={blocks} /> : <p className="text-neutral-600">{ui('previewEmpty')}</p>}
          </div>
        </article>
      </section>
    </div>
  );
}

export function SubmitPanel({ id }: Readonly<{ id: string }>) {
  const [state, action, pending] = useActionState(submitAction, {});
  return (
    <Panel id="submit-title" title="Submit for legal review">
      <p className="text-sm text-neutral-700">Locks the text for review. A different administrator must approve it before it can be published.</p>
      <form action={action} className="space-y-3"><input type="hidden" name="id" value={id} /><Status state={state} />
        <Button type="submit" disabled={pending}>{pending ? 'Submitting…' : 'Submit for review'}</Button></form>
    </Panel>
  );
}

export function ReturnPanel({ id }: Readonly<{ id: string }>) {
  const [state, action, pending] = useActionState(returnAction, {});
  return (
    <Panel id="return-title" title="Return for correction">
      <form action={action} className="space-y-3"><input type="hidden" name="id" value={id} />
        <label className={labelCls}>Reason for the author (recorded in the audit history)<textarea name="reason" required rows={3} maxLength={1000} className={control} /></label>
        <Status state={state} /><Button type="submit" variant="outline" disabled={pending}>{pending ? 'Returning…' : 'Return to draft'}</Button></form>
    </Panel>
  );
}

/** Records an internal approval plus an optional external legal-review reference. It never implies counsel's sign-off. */
export function ApprovePanel({ version }: Readonly<{ version: LegalAdminVersion }>) {
  const [state, action, pending] = useActionState(approveAction, {});
  const [f, setF] = useState({ reviewer: '', reference: '', reviewDate: '', qualification: '', verified: false });
  const composed = composeReviewReference({ ...f, jurisdictionReviewed: version.jurisdiction, versionNo: version.versionNo });
  const length = composed.value?.length ?? 0;
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  return (
    <Panel id="approve-title" title="Approve this version">
      <p role="note" className="rounded-md border border-neutral-300 bg-neutral-50 p-3 text-sm text-neutral-800">
        This records an <strong>internal approval</strong> by a platform administrator. It is <strong>not proof of independent legal-counsel review</strong>.
        Enter the external review details below only if they are true and you can verify them; nothing is invented or implied.
      </p>
      <form action={action} className="space-y-3">
        <input type="hidden" name="id" value={version.id} /><input type="hidden" name="versionNo" value={version.versionNo} /><input type="hidden" name="jurisdictionReviewed" value={version.jurisdiction} />
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={labelCls}>Reviewing lawyer or firm (optional)<input name="reviewer" value={f.reviewer} onChange={set('reviewer')} className={control} /></label>
          <label className={labelCls}>Review reference (optional)<input name="reference" value={f.reference} onChange={set('reference')} className={control} /></label>
          <label className={labelCls}>Review date (optional)<input name="reviewDate" type="date" value={f.reviewDate} onChange={set('reviewDate')} className={control} /></label>
          <label className={labelCls}>Qualification or outstanding issues (optional)<input name="qualification" value={f.qualification} onChange={set('qualification')} className={control} /></label>
        </div>
        <p className="text-sm text-neutral-700">Reviewed: <strong>{version.jurisdiction}</strong>, version <strong>{version.versionNo}</strong> ({version.locale}).</p>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="verified" checked={f.verified} onChange={(e) => setF((p) => ({ ...p, verified: e.target.checked }))} className="mt-1" />
          <span>I have verified the reviewing lawyer or firm named above. If unticked, the reviewer is recorded as “[unverified]”.</span></label>
        <p className="text-xs text-neutral-600" aria-live="polite">Recorded reference: {composed.value ?? 'none'} ({length}/{LEGAL_REVIEW_REFERENCE_MAX} characters)</p>
        {composed.error ? <p role="alert" className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900">{composed.error}</p> : null}
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="confirm" required className="mt-1" /><span>I reviewed this exact version, language and jurisdiction.</span></label>
        <Status state={state} /><Button type="submit" disabled={pending || !!composed.error}>{pending ? 'Approving…' : 'Record internal approval'}</Button>
      </form>
    </Panel>
  );
}

export function TranslationPanel({ version, allowed }: Readonly<{ version: LegalAdminVersion; allowed: LegalTranslationStatus[] }>) {
  const [state, action, pending] = useActionState(translationStatusAction, {});
  const labels: Record<string, string> = { draft: 'Draft translation', in_review: 'Translation under review', approved: 'Approved translation' };
  return (
    <Panel id="translation-title" title="Translation approval">
      <p className="text-sm text-neutral-700">A translation has its own approval, separate from the document approval. Translations are never generated or approved automatically, and the author cannot approve their own translation.</p>
      <form action={action} className="space-y-3"><input type="hidden" name="id" value={version.id} />
        <label className={labelCls}>Translation status
          <select name="status" defaultValue={version.translationStatus === 'not_applicable' ? 'draft' : version.translationStatus} className={control}>
            {allowed.map((s) => <option key={s} value={s}>{labels[s]}</option>)}</select></label>
        <Status state={state} /><Button type="submit" variant="outline" disabled={pending}>{pending ? ui('saving') : 'Record translation status'}</Button></form>
    </Panel>
  );
}

/** Publication: exact identity of what will go public, a valid effective date and a deliberate confirmation. */
export function PublishPanel({ version, documentTitle, blockers }: Readonly<{ version: LegalAdminVersion; documentTitle: string; blockers: string[] }>) {
  const [state, action, pending] = useActionState(publishAction, {});
  const [date, setDate] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [noRef, setNoRef] = useState(false);
  const needsAck = !version.legalReviewReference;
  const ready = blockers.length === 0 && isCalendarDate(date) && confirmed && (!needsAck || noRef);
  return (
    <Panel id="publish-title" title="Publish this version">
      <dl className="grid gap-x-4 gap-y-1 rounded-md bg-neutral-50 p-3 text-sm sm:grid-cols-2">
        <div><dt className="inline font-medium text-neutral-600">Document: </dt><dd className="inline">{documentTitle}</dd></div>
        <div><dt className="inline font-medium text-neutral-600">Version: </dt><dd className="inline">{version.versionNo}</dd></div>
        <div><dt className="inline font-medium text-neutral-600">Language: </dt><dd className="inline">{LANGUAGE[version.locale]} ({version.locale})</dd></div>
        <div><dt className="inline font-medium text-neutral-600">Jurisdiction: </dt><dd className="inline">{version.jurisdiction}</dd></div>
        <div className="sm:col-span-2"><dt className="inline font-medium text-neutral-600">External legal-review reference: </dt><dd className="inline">{version.legalReviewReference ?? 'none recorded'}</dd></div>
      </dl>
      <p role="note" className="text-sm text-neutral-700">Publishing makes this exact text public and supersedes the version it replaces. Real legal agreements need independent legal approval and the Owner’s authorization first.</p>
      {blockers.length > 0 ? <ul role="alert" className="list-disc ps-8 rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900">{blockers.map((b) => <li key={b}>{b}</li>)}</ul> : null}
      <form action={action} className="space-y-3">
        <input type="hidden" name="id" value={version.id} />{needsAck ? <input type="hidden" name="acknowledgeNoReference" value="required" /> : null}
        <label className={labelCls}>Effective date<input name="effectiveDate" type="date" value={date} onChange={(e) => setDate(e.target.value)} required className={control} /></label>
        {needsAck ? <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="noReference" checked={noRef} onChange={(e) => setNoRef(e.target.checked)} className="mt-1" /><span>I understand no external legal-review reference is recorded for this version.</span></label> : null}
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="confirm" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-1" />
          <span>I confirm I am publishing version {version.versionNo} of “{documentTitle}” in {LANGUAGE[version.locale]} for {version.jurisdiction}.</span></label>
        <Status state={state} /><Button type="submit" disabled={pending || !ready}>{pending ? 'Publishing…' : 'Publish version'}</Button>
      </form>
    </Panel>
  );
}
