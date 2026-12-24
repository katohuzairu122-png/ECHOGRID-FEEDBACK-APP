import { describe, expect, it, vi } from 'vitest';
import { DropOriginReservationCoordinator, type DropOriginPort } from './origin-reservation';

const port = (over: Partial<DropOriginPort> = {}): DropOriginPort => ({
  kind: 'tcsa_offer',
  availability: vi.fn(async () => ({ open: true as const, remaining: 2, expiresAt: null })),
  reserve: vi.fn(async () => ({ status: 'reserved' as const, reservationRef: 'ticket-1', expiresAt: null })),
  ...over,
});

/** HFR-12E: the coordinator only reports what the originating service answered, and never promises a reservation it does not hold. */
describe('Drop origin reservation coordinator', () => {
  it('is disabled by default control: nothing reaches the origin', async () => {
    const p = port();
    const c = new DropOriginReservationCoordinator([p], { enabled: false });
    await expect(c.reserve({ kind: 'tcsa_offer', reference: 'x' }, 'cust')).resolves.toEqual({ mode: 'disabled', reserved: false });
    expect(p.availability).not.toHaveBeenCalled(); expect(p.reserve).not.toHaveBeenCalled();
  });

  it('an unsupported origin is redirect-only and promises nothing', async () => {
    const c = new DropOriginReservationCoordinator([port()], { enabled: true });
    expect(c.supports('tcsa_offer')).toBe(true); expect(c.supports('partner_site')).toBe(false);
    await expect(c.reserve({ kind: 'partner_site', reference: 'x' }, 'cust')).resolves.toEqual({ mode: 'redirect', reserved: false, promise: 'none', reason: 'origin_does_not_support_reservation' });
  });

  it('reserves through the origin only after the origin says it is open, and reports a replay as a replay', async () => {
    const p = port({ reserve: vi.fn(async () => ({ status: 'already_reserved' as const, reservationRef: 'ticket-1', expiresAt: null })) });
    const r = await new DropOriginReservationCoordinator([p], { enabled: true }).reserve({ kind: 'tcsa_offer', reference: 'x' }, 'cust');
    expect(r).toMatchObject({ mode: 'reserved', reserved: true, reservationRef: 'ticket-1', replay: true });
  });

  it('a closed or sold-out origin is reported as unavailable and reserve is never attempted', async () => {
    const p = port({ availability: vi.fn(async () => ({ open: false as const, reason: 'sold_out' as const })) });
    const r = await new DropOriginReservationCoordinator([p], { enabled: true }).reserve({ kind: 'tcsa_offer', reference: 'x' }, 'cust');
    expect(r).toEqual({ mode: 'unavailable', reserved: false, reason: 'sold_out' });
    expect(p.reserve).not.toHaveBeenCalled();
  });

  it('an origin error or an ambiguous answer is never a reservation', async () => {
    const boom = port({ reserve: vi.fn(async () => { throw new Error('db down'); }) });
    expect(await new DropOriginReservationCoordinator([boom], { enabled: true }).reserve({ kind: 'tcsa_offer', reference: 'x' }, 'c')).toMatchObject({ mode: 'redirect', reserved: false, promise: 'none' });
    const vague = port({ reserve: vi.fn(async () => ({ status: 'reserved' as const, reservationRef: '', expiresAt: null })) });
    expect(await new DropOriginReservationCoordinator([vague], { enabled: true }).reserve({ kind: 'tcsa_offer', reference: 'x' }, 'c')).toMatchObject({ mode: 'redirect', reserved: false });
  });

  it('refuses two ports for one origin kind', () => {
    expect(() => new DropOriginReservationCoordinator([port(), port()], { enabled: true })).toThrow(/Duplicate/);
  });
});
