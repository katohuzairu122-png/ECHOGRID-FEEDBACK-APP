/** Browser-test stand-in for the customer TCSA server actions. A claim succeeds after a short delay; ?state=error makes it fail. Synthetic only. */
const state = new URLSearchParams(location.search).get('state') ?? 'ok';
export type TcsaCustomerState = { ok?: true; error?: 'unavailable' | 'unavailableNow' };
export async function claimOfferAction(_prev: TcsaCustomerState, form: FormData): Promise<TcsaCustomerState> {
  (window as unknown as { __claimed?: string[] }).__claimed = [...((window as unknown as { __claimed?: string[] }).__claimed ?? []), String(form.get('id'))];
  await new Promise((r) => setTimeout(r, 80));
  return state === 'error' ? { error: 'unavailableNow' } : { ok: true };
}
export const activateTicketAction = claimOfferAction;
