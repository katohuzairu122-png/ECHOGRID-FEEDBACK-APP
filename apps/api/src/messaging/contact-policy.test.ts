import { describe, expect, it } from 'vitest';
import { evaluateStaffContact, type ContactFacts } from './contact-policy';

const ok: ContactFacts = {
  enrolled: true,
  loyaltyStatus: 'active',
  membershipStatus: 'active',
  consent: 'granted',
  customerStatus: 'active',
};

describe('evaluateStaffContact (MSG-D01)', () => {
  it('allows an enrolled, consenting, active customer', () => {
    expect(evaluateStaffContact(ok)).toEqual({ allowed: true, reasons: [] });
  });
  it('blocks a customer who is not enrolled', () => {
    expect(evaluateStaffContact({ ...ok, enrolled: false, loyaltyStatus: null }).reasons).toContain('not_enrolled');
  });
  it('blocks a suspended loyalty account', () => {
    expect(evaluateStaffContact({ ...ok, loyaltyStatus: 'suspended' }).reasons).toEqual(['account_suspended']);
  });
  it('blocks when membership is not active', () => {
    expect(evaluateStaffContact({ ...ok, membershipStatus: 'left' }).reasons).toEqual(['membership_not_active']);
    expect(evaluateStaffContact({ ...ok, membershipStatus: null }).allowed).toBe(false);
  });
  it('blocks withdrawn and missing consent separately (fail closed)', () => {
    expect(evaluateStaffContact({ ...ok, consent: 'withdrawn' }).reasons).toEqual(['consent_withdrawn']);
    expect(evaluateStaffContact({ ...ok, consent: 'none' }).reasons).toEqual(['no_consent']);
  });
  it('blocks a suspended or banned customer', () => {
    expect(evaluateStaffContact({ ...ok, customerStatus: 'banned' }).reasons).toEqual(['customer_not_active']);
  });
  it('reports every failed check in a fixed order', () => {
    const d = evaluateStaffContact({ ...ok, membershipStatus: 'left', consent: 'withdrawn', customerStatus: 'suspended' });
    expect(d.reasons).toEqual(['membership_not_active', 'consent_withdrawn', 'customer_not_active']);
  });
});
