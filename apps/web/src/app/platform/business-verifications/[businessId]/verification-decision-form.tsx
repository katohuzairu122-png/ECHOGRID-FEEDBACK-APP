'use client';

import { decideBusinessVerificationAction } from '@/lib/actions/business-verification';

export type DecisionOption = { value: string; label: string };

/** One decision at a time: the options offered are exactly the transitions the lifecycle allows from the current state; the API still enforces them. */
export function VerificationDecisionForm({ businessId, version, options, reasons, labels }: {
  businessId: string;
  version: number;
  options: DecisionOption[];
  reasons: DecisionOption[];
  labels: { decision: string; reason: string; note: string; submit: string; confirm: string };
}) {
  if (options.length === 0) return null;
  return (
    <form
      action={decideBusinessVerificationAction.bind(null, businessId)}
      className="grid max-w-xl gap-3"
      onSubmit={(event) => { if (!window.confirm(labels.confirm)) event.preventDefault(); }}
    >
      <input type="hidden" name="version" value={version} />
      <label htmlFor="vd-decision" className="text-sm font-medium">{labels.decision}</label>
      <select id="vd-decision" name="decision" required className="rounded border p-2">
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <label htmlFor="vd-reason" className="text-sm font-medium">{labels.reason}</label>
      <select id="vd-reason" name="reasonCode" className="rounded border p-2">
        {reasons.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <label htmlFor="vd-note" className="text-sm font-medium">{labels.note}</label>
      <textarea id="vd-note" name="reasonNote" maxLength={500} className="min-h-20 rounded border p-3" />
      <button type="submit" className="w-fit rounded bg-slate-900 px-4 py-2 text-white">{labels.submit}</button>
    </form>
  );
}
