/**
 * CCP-13: customer-facing kiosk interaction flow.
 *
 * A kiosk is a shared, unattended, public screen. This reducer keeps its behaviour safe by construction: it shows one customer at a time, clears
 * that customer's data after a short privacy window or on dismissal, never keeps customer data in the idle state, and can request a check-in
 * but NEVER a purchase (a purchase needs a cashier, per the scan rules). Only an opaque display reference is held, never contact details.
 * Pure and deterministic: the caller supplies the time and performs the effects. Nothing here talks to a database or a device.
 */

export const KIOSK_PRIVACY_TTL_MS = 30_000;

export type KioskState =
  | { phase: 'attract' }
  | { phase: 'shown'; displayRef: string; shownAtMs: number; checkinRequested: boolean };

export type KioskEvent =
  | { type: 'customer_presented'; displayRef: string; atMs: number }
  | { type: 'request_checkin'; atMs: number }
  | { type: 'dismiss'; atMs: number }
  | { type: 'tick'; atMs: number };

export type KioskEffect = 'show_summary' | 'submit_checkin' | 'clear_display';
export type KioskError = 'busy' | 'not_shown' | 'checkin_already_requested' | 'invalid_event' | 'clock_went_backwards';

export interface KioskResult { state: KioskState; effects: KioskEffect[]; error?: KioskError }

export const INITIAL_KIOSK_STATE: KioskState = Object.freeze({ phase: 'attract' as const });

const REF = /^[A-Za-z0-9_-]{8,64}$/;
const validTime = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
const fail = (state: KioskState, error: KioskError): KioskResult => ({ state, effects: [], error });

export function reduceKiosk(state: KioskState, event: KioskEvent): KioskResult {
  if (!event || !validTime(event.atMs)) return fail(state, 'invalid_event');
  if (state.phase === 'shown') {
    if (event.atMs < state.shownAtMs) return fail(state, 'clock_went_backwards');
    // The privacy window applies to every event: an expired display is cleared before anything else is considered.
    if (event.atMs - state.shownAtMs >= KIOSK_PRIVACY_TTL_MS) {
      const cleared: KioskResult = { state: INITIAL_KIOSK_STATE, effects: ['clear_display'] };
      return event.type === 'customer_presented' ? reduceKiosk(cleared.state, event) : cleared;
    }
  }
  switch (event.type) {
    case 'tick': return { state, effects: [] };
    case 'dismiss': return state.phase === 'shown' ? { state: INITIAL_KIOSK_STATE, effects: ['clear_display'] } : { state, effects: [] };
    case 'customer_presented':
      if (state.phase === 'shown') return fail(state, 'busy');
      if (typeof event.displayRef !== 'string' || !REF.test(event.displayRef)) return fail(state, 'invalid_event');
      return { state: { phase: 'shown', displayRef: event.displayRef, shownAtMs: event.atMs, checkinRequested: false }, effects: ['show_summary'] };
    case 'request_checkin':
      if (state.phase !== 'shown') return fail(state, 'not_shown');
      if (state.checkinRequested) return fail(state, 'checkin_already_requested');
      return { state: { ...state, checkinRequested: true }, effects: ['submit_checkin'] };
    default: return fail(state, 'invalid_event');
  }
}
