import type { CustomerCapacityDto, CustomerCapacityLevel, EntitlementFeatureDto, EntitlementFeatureState } from '@echo-grid-feedback/shared-types';

/**
 * ENT-UX-01 presentation rules (pure, no I/O). Only `locked_subscription` may offer an upgrade: an unavailable capability, an inactive platform control or a
 * missing provider is shown as such and is never presented as purchasable. The server remains authoritative for every capability.
 */
export const GATED_FEATURE_ORDER = [
  'loyalty_programmes', 'card_design', 'marketing_email', 'marketing_sms', 'marketing_whatsapp', 'automation_workflows',
  'segments_rfm', 'analytics_advanced', 'b2b_commercial', 'integrations_centre', 'sandbox',
] as const;

export function canOfferUpgrade(feature: Pick<EntitlementFeatureDto, 'state' | 'minimumPlan'>): boolean {
  return feature.state === 'locked_subscription' && feature.minimumPlan !== null;
}

export function sortFeatures(features: readonly EntitlementFeatureDto[]): EntitlementFeatureDto[] {
  const rank = (f: string) => { const i = (GATED_FEATURE_ORDER as readonly string[]).indexOf(f); return i === -1 ? GATED_FEATURE_ORDER.length : i; };
  return [...features].sort((a, b) => rank(a.feature) - rank(b.feature));
}

export function isFeatureFaint(state: EntitlementFeatureState): boolean {
  return state !== 'available';
}

export type CapacityTone = 'neutral' | 'info' | 'warning' | 'danger';
export function capacityTone(level: CustomerCapacityLevel | null): CapacityTone {
  switch (level) {
    case 'reached': return 'danger';
    case 'prominent_warning': return 'danger';
    case 'upgrade_recommended': return 'warning';
    case 'warning': return 'info';
    default: return 'neutral';
  }
}

/** Show the upgrade recommendation from the 90 percent level, and a plan-limit explanation only when the plan has an enforced limit. */
export function showCapacityUpgrade(capacity: Pick<CustomerCapacityDto, 'level' | 'upgradeTo' | 'limit'>): boolean {
  return capacity.limit !== null && capacity.upgradeTo !== null && (capacity.level === 'upgrade_recommended' || capacity.level === 'prominent_warning' || capacity.level === 'reached');
}
