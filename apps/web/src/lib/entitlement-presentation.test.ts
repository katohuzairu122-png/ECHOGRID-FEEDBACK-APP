import { describe, expect, it } from 'vitest';
import type { EntitlementFeatureDto } from '@echo-grid-feedback/shared-types';
import { GATED_FEATURE_ORDER, canOfferUpgrade, capacityTone, isFeatureFaint, showCapacityUpgrade, sortFeatures } from './entitlement-presentation';

const f = (state: EntitlementFeatureDto['state'], minimumPlan: string | null = 'growth'): EntitlementFeatureDto => ({ feature: 'x', state, minimumPlan });

describe('locked feature presentation rules', () => {
  it('offers an upgrade only for a subscription lock with a named plan', () => {
    expect(canOfferUpgrade(f('locked_subscription'))).toBe(true);
    expect(canOfferUpgrade(f('locked_subscription', null))).toBe(false);
    for (const s of ['available', 'unavailable', 'control_inactive', 'provider_missing'] as const) expect(canOfferUpgrade(f(s))).toBe(false);
  });
  it('shows everything except available features as faint', () => {
    expect(isFeatureFaint('available')).toBe(false);
    for (const s of ['locked_subscription', 'unavailable', 'control_inactive', 'provider_missing'] as const) expect(isFeatureFaint(s)).toBe(true);
  });
  it('orders features by the approved order and puts unknown features last', () => {
    const sorted = sortFeatures([{ feature: 'zzz', state: 'available', minimumPlan: null }, { feature: 'sandbox', state: 'available', minimumPlan: 'business' }, { feature: 'loyalty_programmes', state: 'available', minimumPlan: 'starter' }]);
    expect(sorted.map((x) => x.feature)).toEqual(['loyalty_programmes', 'sandbox', 'zzz']);
    expect(new Set(GATED_FEATURE_ORDER).size).toBe(GATED_FEATURE_ORDER.length);
  });
  it('maps capacity levels to tones and recommends an upgrade from the 90 percent level', () => {
    expect(capacityTone(null)).toBe('neutral');
    expect(capacityTone('ok')).toBe('neutral');
    expect(capacityTone('warning')).toBe('info');
    expect(capacityTone('upgrade_recommended')).toBe('warning');
    expect(capacityTone('prominent_warning')).toBe('danger');
    expect(capacityTone('reached')).toBe('danger');
    expect(showCapacityUpgrade({ level: 'warning', upgradeTo: 'growth', limit: 150 })).toBe(false);
    expect(showCapacityUpgrade({ level: 'upgrade_recommended', upgradeTo: 'growth', limit: 150 })).toBe(true);
    expect(showCapacityUpgrade({ level: 'reached', upgradeTo: 'growth', limit: 150 })).toBe(true);
    expect(showCapacityUpgrade({ level: 'reached', upgradeTo: null, limit: null })).toBe(false);
  });
});
