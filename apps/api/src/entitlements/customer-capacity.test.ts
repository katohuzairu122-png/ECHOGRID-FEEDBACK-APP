import { describe, expect, it } from 'vitest';
import { CAPACITY_HOLDING_STATUSES, PREPARED_CUSTOMER_CAPACITY, STARTER_CUSTOMER_CAPACITY, canAddCustomer, capacityLevel, capacityThresholds, enforcedCapacity, isStarterCapacityEnforced } from './customer-capacity';

describe('Starter customer capacity (Owner: 150 unique customers per business)', () => {
  it('enforces 150 for Starter only; every other plan is not capped by this check', () => {
    expect(STARTER_CUSTOMER_CAPACITY).toBe(150);
    expect(enforcedCapacity('starter')).toBe(150);
    for (const p of ['free', 'growth', 'business', 'enterprise', 'mystery', null, undefined]) expect(enforcedCapacity(p)).toBeNull();
  });
  it('keeps the proposed higher-plan values prepared but unenforced', () => {
    expect(PREPARED_CUSTOMER_CAPACITY).toEqual({ growth: 1000, business: 5000 });
    expect(enforcedCapacity('growth')).toBeNull();
    expect(Object.isFrozen(PREPARED_CUSTOMER_CAPACITY)).toBe(true);
  });
  it('allows the 150th customer and refuses the 151st; existing over-limit businesses only refuse new positions', () => {
    expect(canAddCustomer(148, 150)).toBe(true);
    expect(canAddCustomer(149, 150)).toBe(true);
    expect(canAddCustomer(150, 150)).toBe(false);
    expect(canAddCustomer(180, 150)).toBe(false);
  });
  it('counts pending, active and suspended as holders and frees left, exited and closed memberships', () => {
    expect([...CAPACITY_HOLDING_STATUSES]).toEqual(['pending', 'active', 'suspended']);
  });
  it('uses integer thresholds at 80/90/95/100 percent (120/135/143/150 for a limit of 150)', () => {
    expect(capacityThresholds(150)).toEqual({ warning: 120, upgrade: 135, prominent: 143, reached: 150 });
    expect(capacityThresholds(100)).toEqual({ warning: 80, upgrade: 90, prominent: 95, reached: 100 });
    const levels = [[119, 'ok'], [120, 'warning'], [134, 'warning'], [135, 'upgrade_recommended'], [142, 'upgrade_recommended'], [143, 'prominent_warning'], [149, 'prominent_warning'], [150, 'reached'], [200, 'reached']] as const;
    for (const [n, level] of levels) expect(capacityLevel(n, 150)).toBe(level);
  });
  it('is its own control: only the exact string "true" enforces', () => {
    expect(isStarterCapacityEnforced({ STARTER_CAPACITY_ENFORCEMENT_ENABLED: 'true' })).toBe(true);
    for (const v of [undefined, '', 'TRUE', '1', 'false', ' true']) expect(isStarterCapacityEnforced({ STARTER_CAPACITY_ENFORCEMENT_ENABLED: v })).toBe(false);
  });
});
