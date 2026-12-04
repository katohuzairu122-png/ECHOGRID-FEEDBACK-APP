/**
 * IANA time zones for the shared selector (TZ-D01). Uses the runtime's own list so it never drifts from what
 * Intl can format; a small fallback covers runtimes without Intl.supportedValuesOf.
 */
const FALLBACK = [
  'UTC', 'Africa/Cairo', 'Africa/Johannesburg', 'Africa/Kampala', 'Africa/Lagos', 'Africa/Nairobi',
  'America/Chicago', 'America/Los_Angeles', 'America/New_York', 'America/Sao_Paulo', 'Asia/Dubai',
  'Asia/Karachi', 'Asia/Kolkata', 'Asia/Manila', 'Asia/Shanghai', 'Asia/Tokyo', 'Europe/Berlin',
  'Europe/Istanbul', 'Europe/London', 'Europe/Paris', 'Australia/Sydney',
];

export function listTimezones(current?: string): string[] {
  let zones: string[] = FALLBACK;
  try {
    const supported = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.(
      'timeZone',
    );
    if (supported && supported.length > 0) zones = supported;
  } catch {
    zones = FALLBACK;
  }
  const set = new Set(zones);
  set.add('UTC');
  // A stored value outside the runtime list stays selectable so an edit never silently changes it.
  if (current && current.trim() !== '') set.add(current);
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

export function isValidTimezone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function formatTimezoneLabel(zone: string): string {
  return zone.replace(/_/g, ' ');
}
