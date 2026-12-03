/**
 * CONT-14: the pure mapping from recorded domain facts to automation trigger events (no I/O, clock, environment or database).
 * Events are derived ONLY from confirmed purchase events: a refunded or reversed purchase starts nothing, and a QR scan or kiosk check-in is never a purchase.
 * Every event carries a deterministic `sourceEventId` (`purchase:<purchaseEventId>`), so re-reading the same purchase can never start a second run.
 * Amounts are exact integer thousandths as text (the unit the workflow conditions compare in); no floating point.
 */
import { toMilli } from '../loyalty/money-storage';
import type { WorkflowTrigger } from './workflow-definition';

export interface PurchaseForEvents {
  readonly id: string;
  readonly customerId: string;
  readonly branchId: string | null;
  readonly paymentStatus: 'confirmed' | 'refunded' | 'reversed';
  /** Decimal text, at most three decimals. */
  readonly qualifyingAmount: string;
  /** True when no earlier confirmed purchase exists for this customer in this business. */
  readonly isFirstConfirmedPurchase: boolean;
}

export interface AutomationEventInput {
  readonly trigger: WorkflowTrigger;
  readonly customerId: string;
  readonly sourceEventId: string;
  readonly facts: Record<string, unknown>;
}

export function purchaseToEvents(p: PurchaseForEvents): AutomationEventInput[] {
  if (p.paymentStatus !== 'confirmed') return [];
  const facts: Record<string, unknown> = { purchaseAmountMinor: toMilli(p.qualifyingAmount).toString() };
  if (p.branchId) facts.branchId = p.branchId;
  const base = { customerId: p.customerId, sourceEventId: `purchase:${p.id}`, facts };
  const events: AutomationEventInput[] = [{ ...base, trigger: 'qualifying_purchase' }];
  if (p.isFirstConfirmedPurchase) events.push({ ...base, trigger: 'first_purchase' });
  return events;
}
