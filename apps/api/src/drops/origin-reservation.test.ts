import { describe, expect, it, vi } from 'vitest';
import { AppError } from '../lib/errors';
import { DropOriginReservationCoordinator, type DropOriginPort, type OriginFailureRecord } from './origin-reservation';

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

  describe('HFR-12-R01E operational logging (privacy-safe, still fail closed)', () => {
    const CUSTOMER = '3b9f7d52-1a6c-4c0e-9d11-aaaaaaaaaaaa';
    const REFERENCE = '7c1d2e90-5f3b-4d8a-8e47-bbbbbbbbbbbb';
    const run = async (p: DropOriginPort, log: (r: OriginFailureRecord) => void) =>
      new DropOriginReservationCoordinator([p], { enabled: true, log }).reserve({ kind: 'tcsa_offer', reference: REFERENCE }, CUSTOMER);

    it('records the kind, stage, error class, machine code and a digest, and never the customer, reference or message', async () => {
      const records: OriginFailureRecord[] = [];
      const secret = 'postgres://user:hunter2@host/db proof=abc123 +15551234567 jane@example.test';
      const r = await run(port({ reserve: vi.fn(async () => { throw new AppError(secret, 500, 'ORIGIN_FAILED'); }) }), (x) => records.push(x));
      expect(r).toMatchObject({ mode: 'redirect', reserved: false, promise: 'none' }); // still fail closed
      expect(records).toEqual([{ event: 'drops.origin_reservation_failed', originKind: 'tcsa_offer', stage: 'reserve', errorName: 'AppError', errorCode: 'ORIGIN_FAILED', referenceDigest: expect.stringMatching(/^[0-9a-f]{12}$/) }]);
      const text = JSON.stringify(records);
      for (const forbidden of [CUSTOMER, REFERENCE, 'hunter2', 'abc123', '+1555', 'jane@', 'postgres://']) expect(text).not.toContain(forbidden);
    });

    it('labels an availability failure and an ambiguous answer, and tolerates non-Error throws and a failing logger', async () => {
      const records: OriginFailureRecord[] = [];
      await run(port({ availability: vi.fn(async () => { throw 'plain string'; }) }), (x) => records.push(x));
      await run(port({ reserve: vi.fn(async () => ({ status: 'reserved' as const, reservationRef: '', expiresAt: null })) }), (x) => records.push(x));
      expect(records.map((x) => [x.stage, x.errorName, x.errorCode])).toEqual([['availability', 'NonError', null], ['ambiguous_answer', 'NonError', null]]);
      const r = await run(port({ reserve: vi.fn(async () => { throw new Error('x'); }) }), () => { throw new Error('logger down'); });
      expect(r).toMatchObject({ mode: 'redirect', reserved: false }); // a broken logger never changes the outcome
    });

    it('logs nothing for a normal sold-out or a successful reservation', async () => {
      const records: OriginFailureRecord[] = [];
      await run(port({ availability: vi.fn(async () => ({ open: false as const, reason: 'sold_out' as const })) }), (x) => records.push(x));
      await run(port(), (x) => records.push(x));
      expect(records).toEqual([]);
    });
  });
});
