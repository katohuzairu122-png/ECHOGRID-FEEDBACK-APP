import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { CONTROL_KEYS, PROPOSED_RUNTIME_KEYS, RUNTIME_WRITE_ALLOW_LIST, classifyControl, evaluateConfigChange, isRuntimeWritable } from './config-registry';
import { PLATFORM_PERMISSIONS } from './platform-permissions';

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return sources(p);
    return p.endsWith('.ts') && !p.endsWith('.test.ts') && !p.endsWith('config-registry.ts') ? [p] : [];
  });
}

describe('PCC-18D configuration registry', () => {
  it('classifies every *_ENABLED control the source reads (no switch outside governance) and lists no stale key', () => {
    const found = new Set<string>();
    for (const f of sources(join(__dirname, '..'))) for (const m of readFileSync(f, 'utf8').matchAll(/\b[A-Z][A-Z0-9_]*_ENABLED\b/g)) found.add(m[0]);
    expect([...found].sort()).toEqual([...CONTROL_KEYS].sort());
  });

  it('the runtime write allow-list is empty, so nothing is writable and restricted controls stay protected', () => {
    expect(RUNTIME_WRITE_ALLOW_LIST).toEqual([]);
    for (const k of CONTROL_KEYS) expect(isRuntimeWritable(k)).toBe(false);
    for (const k of ['TENTASHIP_BADGES_ENABLED', 'TENTASHIP_SHUFFLE_ENABLED', 'TENTASHIP_DROPS_ENABLED', 'NETWORK_OFFICIAL_DIRECT_PUBLISHING_ENABLED', 'NETWORK_FEED_ENABLED', 'ENTITLEMENT_ENFORCEMENT_ENABLED', 'B2B_TERMS_ACTIVATION_ENABLED']) {
      expect(classifyControl(k)).toBe('OWNER_APPROVAL_REQUIRED');
    }
  });
});

describe('PCC-18C permission catalogue', () => {
  it('matches the database CHECK of migration 0176 exactly', () => {
    const sqlText = readFileSync(join(__dirname, '../../drizzle/0176_platform_staff_grants.sql'), 'utf8');
    const m = /"platform_staff_grants_permission_check" CHECK \(.*?IN \(([^)]*)\)/.exec(sqlText);
    const inSql = [...(m?.[1] ?? '').matchAll(/'([^']+)'/g)].map((x) => x[1]).sort();
    expect(inSql).toEqual([...PLATFORM_PERMISSIONS].sort());
  });
});

describe('D-3 proposed runtime keys (batch 12): prepared, not enabled', () => {
  it('every proposed key exists in the registry, none is an Owner-approval or Tentaship control, and the proposal grants nothing', () => {
    expect(PROPOSED_RUNTIME_KEYS).toHaveLength(7);
    for (const k of PROPOSED_RUNTIME_KEYS) {
      expect(CONTROL_KEYS).toContain(k);
      expect(classifyControl(k)).toBe('READ_ONLY');
      expect(k.startsWith('TENTASHIP_')).toBe(false);
      expect(evaluateConfigChange(k, true)).toEqual({ allowed: false, code: 'NOT_ALLOW_LISTED' });
    }
  });

  it('with the real empty allow-list every request for every key is refused, whatever the value', () => {
    for (const k of CONTROL_KEYS) for (const v of [true, false, 'true', 1, null]) expect(evaluateConfigChange(k, v).allowed).toBe(false);
    expect(evaluateConfigChange('SOME_OTHER_ENABLED', true)).toEqual({ allowed: false, code: 'UNKNOWN_KEY' });
  });

  it('even if an approved key were allow-listed, it stays refused until it is also classified writable and the value is a boolean', () => {
    const k = 'COMMUNITY_REVIEWS_ENABLED';
    expect(evaluateConfigChange(k, true, { allowList: [k] })).toEqual({ allowed: false, code: 'CLASS_NOT_WRITABLE' });
    expect(evaluateConfigChange(k, 'true', { allowList: [k], classify: () => 'OPERATIONAL' })).toEqual({ allowed: false, code: 'VALUE_NOT_BOOLEAN' });
    expect(evaluateConfigChange(k, false, { allowList: [k], classify: () => 'OPERATIONAL' })).toEqual({ allowed: true });
    // An allow-listed key never widens another key.
    expect(evaluateConfigChange('COMMUNITY_INTERACTIONS_ENABLED', true, { allowList: [k], classify: () => 'OPERATIONAL' })).toEqual({ allowed: false, code: 'NOT_ALLOW_LISTED' });
  });

  it('security, legal-acceptance, Owner-approval and Tentaship controls can never be made writable by the class rule', () => {
    for (const k of ['PLATFORM_IMPERSONATION_ENABLED', 'COMMUNITY_SCREENING_ENABLED', 'ENTITLEMENT_ENFORCEMENT_ENABLED', 'LEGAL_ACCEPTANCE_ENABLED', 'TENTASHIP_SHUFFLE_ENABLED', 'NETWORK_FEED_ENABLED']) {
      expect(evaluateConfigChange(k, true, { allowList: [k] }).allowed).toBe(false);
    }
  });
});
