'use client';

import { moderateB2bParticipationAction } from '@/lib/actions/b2b';

export function ParticipationModerationControls({
  businessId,
  action,
  confirmMessage,
  reasonLabel,
  submitLabel,
}: {
  businessId: string;
  action: 'suspend' | 'reinstate';
  confirmMessage: string;
  reasonLabel: string;
  submitLabel: string;
}) {
  return (
    <form
      action={moderateB2bParticipationAction.bind(null, businessId, action)}
      className="grid min-w-56 gap-2"
      onSubmit={(event) => {
        if (!window.confirm(confirmMessage)) event.preventDefault();
      }}
    >
      <label htmlFor={`reason-${businessId}`}>{reasonLabel}</label>
      <textarea
        id={`reason-${businessId}`}
        name="reason"
        required
        minLength={1}
        maxLength={1000}
        className="min-h-16 rounded border p-2"
      />
      <button type="submit" className="w-fit rounded border px-3 py-2">
        {submitLabel}
      </button>
    </form>
  );
}
