import { loadTcsaCustomer } from '@/lib/tcsa-data';
import type { TcsaOffer, TcsaTicket } from '@/lib/tcsa-types';
import { OffersView } from './offers-view';

/** Member offers (TCSA). Session protection comes from the customer dashboard layout and customerApiFetch; the API decides what this customer may see. */
export default async function OffersPage() {
  const [offers, tickets] = await Promise.all([loadTcsaCustomer<TcsaOffer[]>('/customer-tcsa/publications'), loadTcsaCustomer<TcsaTicket[]>('/customer-tcsa/tickets')]);
  return <OffersView offers={offers} tickets={tickets} />;
}
