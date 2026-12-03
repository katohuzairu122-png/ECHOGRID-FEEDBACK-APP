import { describe, expect, it } from 'vitest';
import { KIOSK_SESSION_MAX_MS, classifyCheckin, isCredentialShaped, newNonce, sessionStatus } from './kiosk-terminal-session';

const cred = `kt_${'a'.repeat(32)}.${'B'.repeat(43)}`;
describe('credential shape', () => {
  it('accepts only the registration format', () => {
    expect(isCredentialShaped(cred)).toBe(true);
    expect(isCredentialShaped(` ${cred} `)).toBe(true);
    for (const bad of ['', 'kt_x.y', cred + 'x', 'Bearer ' + cred, `kt_${'a'.repeat(31)}.${'B'.repeat(43)}`]) expect(isCredentialShaped(bad)).toBe(false);
  });
});
describe('sessionStatus', () => {
  it('is active inside the window and expired at the limit', () => {
    expect(sessionStatus({ credential: cred, pairedAtMs: 1000 }, 1000 + KIOSK_SESSION_MAX_MS - 1)).toBe('active');
    expect(sessionStatus({ credential: cred, pairedAtMs: 1000 }, 1000 + KIOSK_SESSION_MAX_MS)).toBe('expired');
  });
  it('treats a future pairing time (clock went backwards) and malformed data as invalid', () => {
    expect(sessionStatus({ credential: cred, pairedAtMs: 5000 }, 1000)).toBe('invalid');
    for (const bad of [null, undefined, 'x', {}, { credential: 'nope', pairedAtMs: 1 }, { credential: cred, pairedAtMs: Number.NaN }, { credential: cred, pairedAtMs: -1 }]) expect(sessionStatus(bad, 10)).toBe('invalid');
  });
});
describe('classifyCheckin', () => {
  it('maps API results to stable outcomes', () => {
    expect(classifyCheckin(201)).toBe('recorded');
    expect(classifyCheckin(401, 'UNAUTHORIZED')).toBe('session_ended');
    expect(classifyCheckin(404, 'KIOSK_CHECKIN_REFUSED')).toBe('refused');
    expect(classifyCheckin(404, 'NOT_FOUND')).toBe('unavailable');
    expect(classifyCheckin(409, 'KIOSK_DUPLICATE')).toBe('duplicate');
    expect(classifyCheckin(409, 'KIOSK_REPLAY')).toBe('replay');
    expect(classifyCheckin(429)).toBe('rate_limited');
    expect(classifyCheckin(422, 'KIOSK_INVALID')).toBe('refused');
    expect(classifyCheckin(500)).toBe('error');
    expect(classifyCheckin(0)).toBe('error');
  });
});
describe('newNonce', () => {
  it('is 32 hex characters (valid for the API) and not repeated', () => {
    const a = newNonce(); const b = newNonce();
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(a).not.toBe(b);
  });
});
