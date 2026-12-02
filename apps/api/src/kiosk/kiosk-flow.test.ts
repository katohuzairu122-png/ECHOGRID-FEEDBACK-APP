import { describe, expect, it } from 'vitest';
import { INITIAL_KIOSK_STATE, KIOSK_PRIVACY_TTL_MS, reduceKiosk, type KioskState } from './kiosk-flow';

const ref = 'cust_ref_0001';
const shown = (at = 1000): KioskState => reduceKiosk(INITIAL_KIOSK_STATE, { type: 'customer_presented', displayRef: ref, atMs: at }).state;

describe('kiosk flow', () => {
  it('idle holds no customer data and shows one customer when presented', () => {
    expect(INITIAL_KIOSK_STATE).toEqual({ phase: 'attract' });
    expect(reduceKiosk(INITIAL_KIOSK_STATE, { type: 'customer_presented', displayRef: ref, atMs: 1 })).toEqual({
      state: { phase: 'shown', displayRef: ref, shownAtMs: 1, checkinRequested: false }, effects: ['show_summary'] });
  });
  it('refuses a second customer while one is shown', () => {
    expect(reduceKiosk(shown(), { type: 'customer_presented', displayRef: 'other_ref_0002', atMs: 2000 })).toMatchObject({ error: 'busy', effects: [] });
  });
  it('requests a check-in once, never a purchase', () => {
    const r = reduceKiosk(shown(), { type: 'request_checkin', atMs: 2000 });
    expect(r.effects).toEqual(['submit_checkin']);
    expect(JSON.stringify(r)).not.toMatch(/purchase/i);
    expect(reduceKiosk(r.state, { type: 'request_checkin', atMs: 3000 })).toMatchObject({ error: 'checkin_already_requested' });
    expect(reduceKiosk(INITIAL_KIOSK_STATE, { type: 'request_checkin', atMs: 3000 })).toMatchObject({ error: 'not_shown' });
  });
  it('clears the display after the privacy window, on any event', () => {
    const s = shown(1000);
    const at = 1000 + KIOSK_PRIVACY_TTL_MS;
    expect(reduceKiosk(s, { type: 'tick', atMs: at - 1 })).toMatchObject({ state: s, effects: [] });
    expect(reduceKiosk(s, { type: 'tick', atMs: at })).toEqual({ state: INITIAL_KIOSK_STATE, effects: ['clear_display'] });
    expect(reduceKiosk(s, { type: 'request_checkin', atMs: at })).toEqual({ state: INITIAL_KIOSK_STATE, effects: ['clear_display'] });
  });
  it('after expiry the next customer is shown, with the old one cleared first', () => {
    const r = reduceKiosk(shown(1000), { type: 'customer_presented', displayRef: 'other_ref_0002', atMs: 1000 + KIOSK_PRIVACY_TTL_MS });
    expect(r.state).toMatchObject({ phase: 'shown', displayRef: 'other_ref_0002' });
    expect(r.effects).toEqual(['show_summary']);
  });
  it('dismiss clears immediately; dismiss while idle is a no-op', () => {
    expect(reduceKiosk(shown(), { type: 'dismiss', atMs: 1500 })).toEqual({ state: INITIAL_KIOSK_STATE, effects: ['clear_display'] });
    expect(reduceKiosk(INITIAL_KIOSK_STATE, { type: 'dismiss', atMs: 1 })).toEqual({ state: INITIAL_KIOSK_STATE, effects: [] });
  });
  it('fails closed on bad input and a clock that goes backwards', () => {
    expect(reduceKiosk(INITIAL_KIOSK_STATE, { type: 'customer_presented', displayRef: 'a b', atMs: 1 })).toMatchObject({ error: 'invalid_event' });
    expect(reduceKiosk(INITIAL_KIOSK_STATE, { type: 'tick', atMs: NaN })).toMatchObject({ error: 'invalid_event' });
    expect(reduceKiosk(INITIAL_KIOSK_STATE, { type: 'tick', atMs: -1 })).toMatchObject({ error: 'invalid_event' });
    expect(reduceKiosk(shown(5000), { type: 'tick', atMs: 4000 })).toMatchObject({ error: 'clock_went_backwards' });
    expect(reduceKiosk(INITIAL_KIOSK_STATE, { type: 'nope', atMs: 1 } as never)).toMatchObject({ error: 'invalid_event' });
  });
});
