/**
 * Audit timestamps keep the recorded UTC instant (including seconds) but
 * follow the viewer's locale for presentation.
 */
export const B2B_AUDIT_TIMESTAMP = {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  second: '2-digit',
  timeZone: 'UTC',
  timeZoneName: 'short',
} as const satisfies Intl.DateTimeFormatOptions;
