/**
 * CCP-FINAL-04: pure rules for the kiosk terminal screen. A terminal is paired with a registration credential held only for this browser session; the session ends
 * after a fixed time (staff pair it again), on revocation (the API answers 401) or when the tab closes. The screen records a VISIT only: a QR scan never proves a
 * purchase and awards nothing here.
 */
export const KIOSK_SESSION_MAX_MS = 12 * 60 * 60 * 1000;
/** How long a success or rejection stays on screen before the terminal returns to scanning (no customer detail beyond an opaque reference is ever shown). */
export const KIOSK_RESULT_VISIBLE_MS = 8_000;
const CREDENTIAL = /^kt_[0-9a-f]{32}\.[A-Za-z0-9_-]{43}$/;

export interface KioskSession { credential: string; pairedAtMs: number }

export const isCredentialShaped = (value: string): boolean => CREDENTIAL.test(value.trim());

export type SessionStatus = 'active' | 'expired' | 'invalid';
export function sessionStatus(session: unknown, nowMs: number): SessionStatus {
  if (!session || typeof session !== 'object') return 'invalid';
  const s = session as Partial<KioskSession>;
  if (typeof s.credential !== 'string' || !isCredentialShaped(s.credential) || typeof s.pairedAtMs !== 'number' || !Number.isFinite(s.pairedAtMs) || s.pairedAtMs < 0) return 'invalid';
  if (s.pairedAtMs > nowMs) return 'invalid'; // a clock that went backwards must not extend a session
  return nowMs - s.pairedAtMs >= KIOSK_SESSION_MAX_MS ? 'expired' : 'active';
}

export type CheckinOutcome = 'recorded' | 'refused' | 'duplicate' | 'replay' | 'session_ended' | 'rate_limited' | 'unavailable' | 'error';

/** Maps the API's status and stable code to what the terminal shows. The terminal never learns WHY a scan was refused (one generic outcome). */
export function classifyCheckin(status: number, code?: string): CheckinOutcome {
  if (status === 201) return 'recorded';
  if (status === 401) return 'session_ended';
  if (status === 429) return 'rate_limited';
  if (status === 409) return code === 'KIOSK_REPLAY' ? 'replay' : 'duplicate';
  if (status === 404) return code === 'KIOSK_CHECKIN_REFUSED' ? 'refused' : 'unavailable';
  if (status === 422) return 'refused';
  return 'error';
}

/** A one-time nonce for one scan: 32 hex characters from the browser CSPRNG. */
export function newNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}
