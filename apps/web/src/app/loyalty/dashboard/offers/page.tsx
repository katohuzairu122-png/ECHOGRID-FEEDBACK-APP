import { loadTcsaCustomer } from '@/lib/tcsa-data';
import type { TcsaDiscoveryOffer, TcsaDiscoveryPrefs, TcsaOffer, TcsaTicket } from '@/lib/tcsa-types';
import { DiscoveryPanel } from '@/components/tcsa/discovery-panel';
import { OffersView } from './offers-view';

/** Member offers (TCSA). Session protection comes from the customer dashboard layout and customerApiFetch; the API decides what this customer may see. */
export default async function OffersPage() {
  const [offers, tickets, prefs, discovered] = await Promise.all([
    loadTcsaCustomer<TcsaOffer[]>('/customer-tcsa/publications'), loadTcsaCustomer<TcsaTicket[]>('/customer-tcsa/tickets'),
    loadTcsaCustomer<TcsaDiscoveryPrefs>('/customer-tcsa/discovery-preferences'), loadTcsaCustomer<TcsaDiscoveryOffer[]>('/customer-tcsa/discovery'),
  ]);
  return <div className="flex flex-col gap-8"><OffersView offers={offers} tickets={tickets} /><DiscoveryPanel prefs={prefs} offers={discovered} /></div>;
}
