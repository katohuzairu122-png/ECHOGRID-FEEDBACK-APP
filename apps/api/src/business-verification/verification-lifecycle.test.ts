import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  DECISION_ACTORS, VERIFICATION_DECISIONS, VERIFICATION_STATES, VERIFICATION_TRANSITIONS, effectiveState, isVerified, missingDocumentTypes, requiredDocumentTypes, transitionTarget,
} from './verification-lifecycle';

describe('verification lifecycle', () => {
  it('has exactly the seven approved states', () => {
    expect([...VERIFICATION_STATES]).toEqual(['unverified', 'pending', 'under_review', 'verified', 'restricted', 'rejected', 'revoked']);
  });

  it('only `verified` is verified', () => {
    for (const s of VERIFICATION_STATES) expect(isVerified(s)).toBe(s === 'verified');
  });

  it('restoration after a loss always passes through an administrative review', () => {
    for (const lost of ['restricted', 'revoked', 'rejected'] as const) {
      expect(transitionTarget(lost, 'verify')).toBeNull();
    }
    expect(transitionTarget('restricted', 'reopen')).toBe('under_review');
    expect(transitionTarget('under_review', 'verify')).toBe('verified');
    expect(transitionTarget('revoked', 'submit')).toBe('pending'); // a revoked business must submit again, then be reviewed
  });

  it('a business can only submit; every judgement is an administrator decision; expiry is the system', () => {
    const businessOnly = VERIFICATION_DECISIONS.filter((d) => DECISION_ACTORS[d] === 'business');
    expect(businessOnly).toEqual(['submit']);
    for (const d of ['verify', 'reject', 'restrict', 'revoke', 'reopen', 'start_review'] as const) expect(DECISION_ACTORS[d]).toBe('platform_admin');
    expect(DECISION_ACTORS.expire).toBe('system');
  });

  it('no decision self-verifies: nothing leads to verified except an administrator reviewing', () => {
    const intoVerified = VERIFICATION_DECISIONS.filter((d) => VERIFICATION_TRANSITIONS[d].some(([, to]) => to === 'verified'));
    expect(intoVerified).toEqual(['verify']);
  });

  it('an expired verification is not verified, whatever the stored state', () => {
    const now = new Date('2026-12-04T00:00:00Z');
    expect(effectiveState('verified', new Date('2026-12-03T00:00:00Z'), now)).toBe('under_review');
    expect(effectiveState('verified', new Date('2026-12-05T00:00:00Z'), now)).toBe('verified');
    expect(effectiveState('verified', null, now)).toBe('verified');
    expect(effectiveState('pending', new Date('2020-01-01T00:00:00Z'), now)).toBe('pending');
  });

  it('requires evidence by entity type and jurisdiction, and email alone satisfies nothing', () => {
    expect(requiredDocumentTypes('registered_company', 'FR')).toEqual(['registration_certificate', 'operating_location_proof', 'representative_authorisation']);
    expect(requiredDocumentTypes('sole_trader', 'GB')).toEqual(['identity_document', 'operating_location_proof', 'representative_authorisation']);
    expect(requiredDocumentTypes('sole_trader', 'KE')).toContain('registration_certificate');
    expect(missingDocumentTypes('registered_company', 'GB', [])).toHaveLength(3);
    expect(missingDocumentTypes('registered_company', 'GB', ['registration_certificate', 'operating_location_proof', 'representative_authorisation'])).toEqual([]);
  });

  it('matches the database transition guard in migration 0135', () => {
    const sql = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../drizzle/0135_od33_business_verification.sql'), 'utf8');
    const guard = sql.slice(sql.indexOf('CREATE FUNCTION business_verification_guard'), sql.indexOf('CREATE TRIGGER business_verifications_guard_trg'));
    const sqlPairs = [...guard.matchAll(/\('([a-z_]+)','([a-z_]+)'\)/g)].map((m) => `${m[1]}>${m[2]}`).sort();
    const codePairs = [...new Set(VERIFICATION_DECISIONS.flatMap((d) => VERIFICATION_TRANSITIONS[d].map(([f, t]) => `${f}>${t}`)))].sort();
    expect(sqlPairs).toEqual(codePairs);
  });
});
