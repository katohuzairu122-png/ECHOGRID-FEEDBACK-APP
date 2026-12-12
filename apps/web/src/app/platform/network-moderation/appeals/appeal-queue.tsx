'use client';

import { useActionState } from 'react';
import { decideAppealAction, type TriageState } from '../triage-actions';
import { POLICY_REASON_LABEL, type AppealRow } from '../triage';
import { reasons } from '../moderation';

const EMPTY: TriageState = {};

function Row({ row }: { row: AppealRow }) {
  const [state, action, pending] = useActionState(decideAppealAction, EMPTY);
  const id = `appeal-${row.id}`;
  return (
    <li className="space-y-2 rounded border p-3" data-testid="appeal-row">
      <p className="font-medium">{row.businessName ?? 'Business'} · {row.decisionKind.replaceAll('_', ' ')} · severity {row.severity} · filed {row.filedAt.slice(0, 10)}</p>
      <p className="text-sm">Original reason: {row.reasonCode ? (POLICY_REASON_LABEL[row.reasonCode as (typeof reasons)[number]] ?? row.reasonCode) : 'none recorded'} · Reviewer needed: {row.requiredReviewer}</p>
      <blockquote className="whitespace-pre-wrap border-s-4 ps-3 text-sm" dir="auto">{row.statement}</blockquote>
      <form action={action} className="space-y-2" aria-labelledby={`${id}-t`}>
        <span id={`${id}-t`} className="sr-only">Decide this appeal</span>
        <input type="hidden" name="id" value={row.id} />
        <fieldset>
          <legend className="text-sm font-medium">Decision</legend>
          {(['upheld', 'overturned', 'modified'] as const).map((o) => (
            <label key={o} className="me-3 text-sm"><input type="radio" name="outcome" value={o} required /> {o === 'upheld' ? 'Uphold' : o === 'overturned' ? 'Overturn' : 'Modify'}</label>
          ))}
        </fieldset>
        <label className="block text-sm">Replacement reason (modify only)
          <select name="replacement" defaultValue="" className="ms-1 rounded border p-1">
            <option value="">None</option>
            {reasons.map((r) => <option key={r} value={r}>{POLICY_REASON_LABEL[r]}</option>)}
          </select>
        </label>
        <label className="block text-sm" htmlFor={`${id}-reason`}>Reason for the decision (shown to the business)</label>
        <textarea id={`${id}-reason`} name="reason" required maxLength={1000} rows={3} className="w-full rounded border p-2" disabled={pending} />
        <label className="block text-sm"><input type="checkbox" name="confirm" /> Confirm this decision</label>
        <button type="submit" disabled={pending} className="rounded border px-3 py-2">Record decision</button>
      </form>
      {state.error ? <p role="alert">{state.error}</p> : null}
      {state.notice ? <p role="status">{state.notice}</p> : null}
    </li>
  );
}

export function AppealQueue({ rows }: { rows: AppealRow[] }) {
  if (rows.length === 0) return <p data-testid="appeals-empty">There are no open appeals.</p>;
  return <ul className="space-y-3" aria-label="Open appeals">{rows.map((r) => <Row key={r.id} row={r} />)}</ul>;
}
