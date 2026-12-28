import type { Bindings } from '../../config/env';

/** D12-TRANSITION-RECONCILIATION-R01: the canonical programme transition runtime stays dark unless its own control is exactly "true". Independent of every other control. */
export const isLoyaltyTransitionsEnabled = (env: Pick<Bindings, 'LOYALTY_TRANSITIONS_ENABLED'>): boolean => env.LOYALTY_TRANSITIONS_ENABLED === 'true';

/** A transition proof is its own type: a closure or cashier-administration proof can never authorise a transition, and vice versa. */
export const TRANSITION_REAUTH_TYPE = 'loyalty_transition_reauth';
