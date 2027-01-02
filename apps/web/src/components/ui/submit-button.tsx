'use client';

import type { ButtonHTMLAttributes } from 'react';
import { useFormStatus } from 'react-dom';

/**
 * UWS-05 EXECUTE stage: the submit control of a server-action form. While the action runs it is disabled and announces that it is busy, so a
 * second tap cannot submit the same operation twice. `confirmMessage` (already translated by the caller) adds a REVIEW step for a destructive
 * action: cancelling the browser confirmation sends nothing. Presentation only; the server action stays the authority.
 */
export function SubmitButton({ confirmMessage, disabled, onClick, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { confirmMessage?: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      {...props}
      type="submit"
      disabled={pending || disabled}
      aria-busy={pending || undefined}
      onClick={(event) => {
        if (confirmMessage && !window.confirm(confirmMessage)) { event.preventDefault(); return; }
        onClick?.(event);
      }}
    />
  );
}
