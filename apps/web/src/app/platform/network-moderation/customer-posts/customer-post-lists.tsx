'use client';

import { useActionState } from 'react';
import { reasons } from '../moderation';
import { POLICY_REASON_LABEL } from '../triage';
import { decideRevisionAction, removePostAction, resolveReportAction, type CustomerPostState } from './actions';
import { copy as labels } from './copy';
import type { PendingPost, PublishedPost, ReportRow } from './model';

const EMPTY: CustomerPostState = {};
const reasonText = (code: string) => (POLICY_REASON_LABEL as Record<string, string>)[code] ?? code.replaceAll('_', ' ');
const day = (iso: string) => iso.slice(0, 10);
const btn = 'min-h-11 rounded border px-3 py-2 disabled:opacity-60';

function Feedback({ state }: { state: CustomerPostState }) {
  return (<>{state.error ? <p role="alert">{state.error}</p> : null}{state.notice ? <p role="status">{state.notice}</p> : null}</>);
}

function PendingRow({ post }: { post: PendingPost }) {
  const [state, action, pending] = useActionState(decideRevisionAction, EMPTY);
  return (
    <li className="space-y-2 rounded border p-3" data-testid="pending-post" data-handle={post.handle}>
      <p className="text-sm">{labels.kinds[post.kind] ?? post.kind} · {labels.revision(post.revisionNo)} · {labels.submitted(day(post.submittedAt))} · {labels.localeLabel(post.locale)}</p>
      <p className="whitespace-pre-wrap break-words" dir="auto" data-testid="post-body">{post.body}</p>
      <form action={action} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="revisionId" value={post.revisionId} />
        <button type="submit" name="operation" value="approve" disabled={pending} className={btn}>{labels.approve}</button>
        <label className="text-sm">{labels.reasonLabel}
          <select name="reason" defaultValue="" className="ms-1 min-h-11 rounded border p-1">
            <option value="">{labels.chooseReason}</option>
            {reasons.map((r) => <option key={r} value={r}>{POLICY_REASON_LABEL[r]}</option>)}
          </select>
        </label>
        <button type="submit" name="operation" value="reject" disabled={pending} className={btn}>{labels.reject}</button>
      </form>
      <Feedback state={state} />
    </li>
  );
}

function PublishedRow({ post }: { post: PublishedPost }) {
  const [state, action, pending] = useActionState(removePostAction, EMPTY);
  return (
    <li className="space-y-2 rounded border p-3" data-testid="published-post" data-handle={post.handle}>
      <p className="text-sm">{labels.kinds[post.kind] ?? post.kind} · {labels.publishedOn(day(post.publishedAt))} · {labels.localeLabel(post.locale)}</p>
      <p className="whitespace-pre-wrap break-words" dir="auto" data-testid="post-body">{post.body}</p>
      <form action={action} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="handle" value={post.handle} />
        <label className="text-sm"><input type="checkbox" name="confirm" /> {labels.confirmAction}</label>
        <button type="submit" disabled={pending} className={btn}>{labels.remove}</button>
      </form>
      <Feedback state={state} />
    </li>
  );
}

function ReportItem({ report }: { report: ReportRow }) {
  const [state, action, pending] = useActionState(resolveReportAction, EMPTY);
  return (
    <li className="space-y-2 rounded border p-3" data-testid="report" data-report={report.reportId}>
      <p className="text-sm">{labels.kinds[report.kind] ?? report.kind} · {labels.reportReason}: {reasonText(report.reasonCode)} · {day(report.createdAt)} · {labels.openReports(report.openReports)}</p>
      {report.body === null ? <p className="text-sm">{labels.unavailableContent}</p> : <p className="whitespace-pre-wrap break-words" dir="auto" data-testid="post-body">{report.body}</p>}
      {report.note ? <p className="text-sm"><span className="font-medium">{labels.reportNote}:</span> <bdi>{report.note}</bdi></p> : null}
      <form action={action} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="reportId" value={report.reportId} />
        <button type="submit" name="operation" value="dismiss" disabled={pending} className={btn}>{labels.dismiss}</button>
        <label className="text-sm"><input type="checkbox" name="confirm" /> {labels.confirmAction}</label>
        <button type="submit" name="operation" value="remove" disabled={pending} className={btn}>{labels.removeContent}</button>
      </form>
      <Feedback state={state} />
    </li>
  );
}

export function PendingList({ rows }: { rows: PendingPost[] }) {
  if (rows.length === 0) return <p data-testid="list-empty">{labels.noPending}</p>;
  return <ul className="space-y-3" aria-label={labels.listPending}>{rows.map((p) => <PendingRow key={p.revisionId} post={p} />)}</ul>;
}
export function PublishedList({ rows }: { rows: PublishedPost[] }) {
  if (rows.length === 0) return <p data-testid="list-empty">{labels.noPublished}</p>;
  return <ul className="space-y-3" aria-label={labels.listPublished}>{rows.map((p) => <PublishedRow key={p.handle} post={p} />)}</ul>;
}
export function ReportList({ rows }: { rows: ReportRow[] }) {
  if (rows.length === 0) return <p data-testid="list-empty">{labels.noReports}</p>;
  return <ul className="space-y-3" aria-label={labels.listReports}>{rows.map((r) => <ReportItem key={r.reportId} report={r} />)}</ul>;
}
