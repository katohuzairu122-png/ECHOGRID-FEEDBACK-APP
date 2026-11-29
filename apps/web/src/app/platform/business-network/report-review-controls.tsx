'use client';

import { reviewB2bReportAction } from '@/lib/actions/b2b';

export function ReportReviewControls({
  reportId,
  confirmMessage,
  reasonLabel,
  reviewingLabel,
  resolvedLabel,
  dismissedLabel,
}: {
  reportId: string;
  confirmMessage: string;
  reasonLabel: string;
  reviewingLabel: string;
  resolvedLabel: string;
  dismissedLabel: string;
}) {
  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        if (!window.confirm(confirmMessage)) event.preventDefault();
      }}
    >
      <label htmlFor="reviewReason">{reasonLabel}</label>
      <textarea
        id="reviewReason"
        name="reason"
        required
        minLength={1}
        maxLength={1000}
        className="min-h-24 rounded border p-3"
      />
      <div className="flex flex-wrap gap-2">
        <button
          formAction={reviewB2bReportAction.bind(null, reportId, 'reviewing')}
          className="rounded border px-3 py-2"
        >
          {reviewingLabel}
        </button>
        <button
          formAction={reviewB2bReportAction.bind(null, reportId, 'resolved')}
          className="rounded bg-slate-900 px-3 py-2 text-white"
        >
          {resolvedLabel}
        </button>
        <button
          formAction={reviewB2bReportAction.bind(null, reportId, 'dismissed')}
          className="rounded border px-3 py-2"
        >
          {dismissedLabel}
        </button>
      </div>
    </form>
  );
}
