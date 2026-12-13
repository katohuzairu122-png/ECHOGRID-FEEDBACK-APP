import { describe, expect, it } from 'vitest';
import { B2B_AUDIT_TIMESTAMP } from './audit-timestamp';

describe('Business Network audit timestamp display', () => {
  const instant = new Date('2026-12-12T19:53:21+03:00');

  it('renders the same UTC instant including seconds', () => {
    const formatter = new Intl.DateTimeFormat('en-GB', B2B_AUDIT_TIMESTAMP);
    const parts = Object.fromEntries(formatter.formatToParts(instant).map(({ type, value }) => [type, value]));
    expect(formatter.resolvedOptions().timeZone).toBe('UTC');
    expect(parts).toMatchObject({ day: '12', year: '2026', hour: '16', minute: '53', second: '21' });
  });

  it('uses locale-specific presentation without changing timezone', () => {
    const french = new Intl.DateTimeFormat('fr', B2B_AUDIT_TIMESTAMP);
    const arabic = new Intl.DateTimeFormat('ar', B2B_AUDIT_TIMESTAMP);
    expect(french.format(instant)).not.toEqual(arabic.format(instant));
    expect(arabic.resolvedOptions().timeZone).toBe('UTC');
  });
});
