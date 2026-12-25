import { sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { AppError } from '../lib/errors';
import { TcsaService } from '../campaigns/tcsa/tcsa.service';
import { countIssuedTickets } from '../campaigns/tcsa/tcsa.store';
import type { DropOriginPort, OriginAvailability, OriginReservation } from './origin-reservation';

type Row = Record<string, unknown>;
const rowsOf = (r: unknown): Row[] => ((r as { rows?: Row[] }).rows ?? []);

/**
 * HFR-12E: the TCSA offer as a Drop origin. Reservation is the offer's OWN claim (TcsaService.claim: membership, audience, entitlement, then the ticket
 * insert under the publication's row lock, which is the transactional capacity and per-customer limit). Drops adds no second counter. Idempotency is the
 * customer's existing live ticket for that offer; expiry is the offer's own end time (a ticket cannot outlive it).
 */
export class TcsaDropOriginPort implements DropOriginPort {
  readonly kind = 'tcsa_offer';
  constructor(private readonly db: Database, private readonly now: () => Date = () => new Date(), private readonly tcsa: TcsaService = new TcsaService(db, now)) {}

  private async publication(reference: string): Promise<{ terms: { quantity: number; starts: number; ends: number }; businessId: string } | null> {
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(reference)) return null;
    const r = rowsOf(await this.db.execute(sql`select business_id, terms from tcsa_publications where id = ${reference}::uuid and status = 'active' and terms is not null`))[0];
    return r ? { terms: r.terms as { quantity: number; starts: number; ends: number }, businessId: String(r.business_id) } : null;
  }

  private async liveTicket(reference: string, customerId: string): Promise<string | null> {
    const r = rowsOf(await this.db.execute(sql`select id from tcsa_tickets where publication_id = ${reference}::uuid and customer_id = ${customerId}::uuid and state in ('claimed','active') order by claimed_at limit 1`))[0];
    return r ? String(r.id) : null;
  }

  async availability(reference: string, customerId: string): Promise<OriginAvailability> {
    const pub = await this.publication(reference);
    if (!pub) return { open: false, reason: 'not_found' };
    const at = this.now().getTime();
    if (at < pub.terms.starts) return { open: false, reason: 'not_open' };
    if (at >= pub.terms.ends) return { open: false, reason: 'expired' };
    if (await this.liveTicket(reference, customerId)) return { open: true, remaining: null, expiresAt: new Date(pub.terms.ends) };
    const issued = await countIssuedTickets(this.db, reference); // the origin's own capacity rule, not a second copy
    const remaining = Math.max(0, pub.terms.quantity - issued);
    return remaining > 0 ? { open: true, remaining, expiresAt: new Date(pub.terms.ends) } : { open: false, reason: 'sold_out' };
  }

  async reserve(reference: string, customerId: string): Promise<OriginReservation> {
    const pub = await this.publication(reference);
    if (!pub) return { status: 'unavailable', reason: 'not_found' };
    const expiresAt = new Date(pub.terms.ends);
    const existing = await this.liveTicket(reference, customerId);
    if (existing) return { status: 'already_reserved', reservationRef: existing, expiresAt };
    try {
      const ticket = await this.tcsa.claim(customerId, reference);
      return { status: 'reserved', reservationRef: ticket.id, expiresAt };
    } catch (error) {
      // A concurrent claim by the same customer may have won the lock first: that is the SAME reservation, not a second one.
      const raced = await this.liveTicket(reference, customerId);
      if (raced) return { status: 'already_reserved', reservationRef: raced, expiresAt };
      if (error instanceof AppError && error.code === 'ALLOCATION_EXHAUSTED') return { status: 'unavailable', reason: 'sold_out' };
      if (error instanceof AppError && [403, 404, 409].includes(error.status)) {
        // The origin refused under its lock. If the offer is now exhausted that is the reason; anything else is eligibility (membership, audience, plan, limit).
        const now = await this.availability(reference, customerId);
        return { status: 'unavailable', reason: !now.open && now.reason === 'sold_out' ? 'sold_out' : 'not_eligible' };
      }
      throw error; // unknown failure: the coordinator turns it into a redirect that promises nothing
    }
  }
}
