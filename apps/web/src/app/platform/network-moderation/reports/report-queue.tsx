'use client';

import { useActionState } from 'react';
import { triageReportAction, type TriageState } from '../triage-actions';
import { POLICY_REASON_LABEL, REPORT_REASON_LABEL, type ReportGroup } from '../triage';
import { reasons } from '../moderation';

const EMPTY: TriageState = {};
type ReportLabels = Readonly<{ openReports: string; noReports: string; hidePending: string; dismissReports: string; rescreenPolicy: string; confirmViolation: string }>;

function Row({ group, labels }: { group: ReportGroup; labels: ReportLabels }) {
  const [state, action, pending] = useActionState(triageReportAction, EMPTY);
  const id = `report-${group.postHandle}`;
  return (
    <li className="space-y-2 rounded border p-3" data-testid="report-group" data-urgent={group.urgent}>
      <p className="font-medium">
        {group.urgent ? <strong>Urgent · </strong> : null}{group.businessName ?? 'Business'} · {group.reportCount} report{group.reportCount === 1 ? '' : 's'}
        {group.hiddenPending ? ' · hidden pending review' : ''}
      </p>
      <p className="text-sm">Reasons: {group.reasons.map((r) => REPORT_REASON_LABEL[r] ?? r).join(', ')} · Post state: {group.postState} · Oldest: {group.oldestAt.slice(0, 10)}</p>
      <form action={action} className="flex flex-wrap items-center gap-2" aria-labelledby={`${id}-t`}>
        <span id={`${id}-t`} className="sr-only">Actions for this post</span>
        <input type="hidden" name="handle" value={group.postHandle} />
        <button type="submit" name="operation" value="rescreen" disabled={pending} className="rounded border px-3 py-2">{labels.rescreenPolicy}</button>
        <label className="text-sm"><input type="checkbox" name="confirm" /> Confirm the action below</label>
        {group.urgent && !group.hiddenPending ? <button type="submit" name="operation" value="hide" disabled={pending} className="rounded border px-3 py-2">{labels.hidePending}</button> : null}
        <button type="submit" name="operation" value="dismiss" disabled={pending} className="rounded border px-3 py-2">{labels.dismissReports}</button>
        <label className="text-sm">Reason
          <select name="reason" defaultValue="" className="ms-1 rounded border p-1">
            <option value="">Use the reported reason</option>
            {reasons.map((r) => <option key={r} value={r}>{POLICY_REASON_LABEL[r]}</option>)}
          </select>
        </label>
        <button type="submit" name="operation" value="confirm" disabled={pending} className="rounded border px-3 py-2">{labels.confirmViolation}</button>
      </form>
      {state.error ? <p role="alert">{state.error}</p> : null}
      {state.notice ? <p role="status">{state.notice}</p> : null}
      {state.rescreen ? (
        <div role="status" className="text-sm" data-testid="rescreen-result">
          <p>Policy {state.rescreen.policyVersion}: {state.rescreen.verdict.replaceAll('_', ' ')}</p>
          {state.rescreen.checks.length === 0 ? <p>No failing checks.</p> : (
            <ul className="list-disc ps-5">{state.rescreen.checks.map((c) => <li key={c.id}>{c.id.replaceAll('_', ' ')}: {c.status.replaceAll('_', ' ')}{c.reasonCode ? ` (${c.reasonCode.replaceAll('_', ' ')})` : ''}</li>)}</ul>
          )}
        </div>
      ) : null}
    </li>
  );
}

export function ReportQueue({ groups, labels }: { groups: ReportGroup[]; labels: ReportLabels }) {
  if (groups.length === 0) return <p data-testid="reports-empty">{labels.noReports}</p>;
  return <ul className="space-y-3" aria-label={labels.openReports}>{groups.map((g) => <Row key={g.postHandle} group={g} labels={labels} />)}</ul>;
}
