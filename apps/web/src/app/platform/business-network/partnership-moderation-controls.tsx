'use client';

import { moderateB2bPartnershipAction } from '@/lib/actions/b2b';

export function PartnershipModerationControls({
  partnershipId,
  status,
  reportId,
  confirmMessage,
  reasonLabel,
  actionLabel,
  suspendLabel,
  reinstateLabel,
  terminateLabel,
}: {
  partnershipId: string;
  status: 'active' | 'suspended' | 'terminated';
  reportId?: string;
  confirmMessage: string;
  reasonLabel: string;
  actionLabel: string;
  suspendLabel: string;
  reinstateLabel: string;
  terminateLabel: string;
}) {
  return (
    <form
      action={moderateB2bPartnershipAction.bind(null, partnershipId)}
      className="grid gap-3"
      onSubmit={(event) => {
        if (!window.confirm(confirmMessage)) event.preventDefault();
      }}
    >
      {reportId && <input type="hidden" name="reportId" value={reportId} />}
      {status === 'terminated' ? (
        <p role="status">{terminateLabel}</p>
      ) : (
        <>
          <label htmlFor="moderationAction">{actionLabel}</label>
          <select
            id="moderationAction"
            name="action"
            required
            defaultValue={status === 'active' ? 'suspend' : 'reinstate'}
            className="rounded border p-2"
          >
            {status === 'active' ? (
              <option value="suspend">{suspendLabel}</option>
            ) : (
              <option value="reinstate">{reinstateLabel}</option>
            )}
            <option value="terminate">{terminateLabel}</option>
          </select>
          <label htmlFor="moderationReason">{reasonLabel}</label>
          <textarea
            id="moderationReason"
            name="reason"
            required
            minLength={1}
            maxLength={1000}
            className="min-h-24 rounded border p-3"
          />
          <button type="submit" className="w-fit rounded bg-slate-900 px-4 py-2 text-white">
            {actionLabel}
          </button>
        </>
      )}
    </form>
  );
}
