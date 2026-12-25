import { createHash } from 'node:crypto';
/**
 * HFR-12E Tentaship Drops cross-service reservation protocol (runtime activation DISABLED by TENTASHIP_DROPS_ENABLED; no route exists in this block).
 *
 * A Drop is discovery and distribution. It never holds its own inventory for someone else's stock: it asks the ORIGINATING service (the one that owns the
 * offer, its capacity and its eligibility) to reserve through that service's own atomic mechanism, and it reports exactly what the origin answered.
 *   - The origin decides availability, capacity (a transactional, row-locked count), eligibility and expiry; Drops never overrides it.
 *   - Idempotent: asking again for the same customer and offer returns the SAME reservation (`already_reserved`), never a second unit.
 *   - Unsupported origin (no port registered) => `redirect` with `reserved: false` and NO promise of a reservation; the customer is sent to the origin.
 *   - Fail closed: the control off, a port error or an ambiguous answer is never reported as a reservation.
 */
export type DropOriginKind = string;
export interface DropOriginRef { kind: DropOriginKind; reference: string }

export type OriginUnavailableReason = 'sold_out' | 'not_eligible' | 'not_open' | 'expired' | 'not_found';
export type OriginAvailability =
  | { open: true; remaining: number | null; expiresAt: Date | null }
  | { open: false; reason: OriginUnavailableReason };
export type OriginReservation =
  | { status: 'reserved' | 'already_reserved'; reservationRef: string; expiresAt: Date | null }
  | { status: 'unavailable'; reason: OriginUnavailableReason };

/** What an originating service must provide to take part. Both calls are made on the server with the customer taken from the authenticated session. */
export interface DropOriginPort {
  readonly kind: DropOriginKind;
  availability(reference: string, customerId: string): Promise<OriginAvailability>;
  /** MUST be atomic and idempotent per (customer, offer): the origin's own transaction enforces capacity under lock. */
  reserve(reference: string, customerId: string): Promise<OriginReservation>;
}

export type DropReservationResult =
  | { mode: 'reserved'; reserved: true; reservationRef: string; expiresAt: Date | null; replay: boolean }
  | { mode: 'unavailable'; reserved: false; reason: OriginUnavailableReason }
  | { mode: 'redirect'; reserved: false; promise: 'none'; reason: 'origin_does_not_support_reservation' }
  | { mode: 'disabled'; reserved: false };

/**
 * HFR-12-R01E: a privacy-safe operational record of an origin failure. It carries the origin KIND, the stage, the error's class name and (for the platform's own
 * AppError) its machine code, plus a short one-way digest of the offer reference for correlation. It NEVER carries the customer id, the raw reference, an error
 * message (messages can echo identifiers or SQL), a stack, a token or any proof.
 */
export interface OriginFailureRecord { event: 'drops.origin_reservation_failed'; originKind: string; stage: 'availability' | 'reserve' | 'ambiguous_answer'; errorName: string; errorCode: string | null; referenceDigest: string }
const defaultLog = (record: OriginFailureRecord): void => { console.warn(JSON.stringify(record)); };
const digestReference = (reference: string): string => createHash('sha256').update(reference).digest('hex').slice(0, 12);
const codeOf = (error: unknown): string | null => {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && /^[A-Z][A-Z0-9_]{1,63}$/.test(code) ? code : null;
};

export class DropOriginReservationCoordinator {
  private readonly ports = new Map<DropOriginKind, DropOriginPort>();
  constructor(ports: readonly DropOriginPort[], private readonly options: { enabled: boolean; log?: (record: OriginFailureRecord) => void }) {
    for (const port of ports) {
      if (this.ports.has(port.kind)) throw new Error(`Duplicate Drop origin port: ${port.kind}`);
      this.ports.set(port.kind, port);
    }
  }

  /** Which origin kinds can promise a reservation. Anything else is redirect-only. */
  supports(kind: DropOriginKind): boolean { return this.ports.has(kind); }

  async reserve(origin: DropOriginRef, customerId: string): Promise<DropReservationResult> {
    if (!this.options.enabled) return { mode: 'disabled', reserved: false };
    const port = this.ports.get(origin.kind);
    if (!port) return { mode: 'redirect', reserved: false, promise: 'none', reason: 'origin_does_not_support_reservation' };
    const fail = (stage: OriginFailureRecord['stage'], error: unknown): void => {
      try {
        (this.options.log ?? defaultLog)({ event: 'drops.origin_reservation_failed', originKind: origin.kind, stage, errorName: error instanceof Error ? error.name : 'NonError', errorCode: codeOf(error), referenceDigest: digestReference(origin.reference) });
      } catch { /* logging must never change the outcome */ }
    };
    let stage: 'availability' | 'reserve' = 'availability';
    try {
      const availability = await port.availability(origin.reference, customerId);
      if (!availability.open) return { mode: 'unavailable', reserved: false, reason: availability.reason };
      stage = 'reserve';
      const outcome = await port.reserve(origin.reference, customerId);
      if (outcome.status === 'unavailable') return { mode: 'unavailable', reserved: false, reason: outcome.reason };
      if ((outcome.status !== 'reserved' && outcome.status !== 'already_reserved') || !outcome.reservationRef) {
        fail('ambiguous_answer', null);
        return { mode: 'redirect', reserved: false, promise: 'none', reason: 'origin_does_not_support_reservation' }; // ambiguous answer: promise nothing
      }
      return { mode: 'reserved', reserved: true, reservationRef: outcome.reservationRef, expiresAt: outcome.expiresAt, replay: outcome.status === 'already_reserved' };
    } catch (error) {
      fail(stage, error);
      return { mode: 'redirect', reserved: false, promise: 'none', reason: 'origin_does_not_support_reservation' }; // origin error: never a promise
    }
  }
}
