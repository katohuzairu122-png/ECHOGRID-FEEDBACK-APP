import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { CONTROL_KEYS, RUNTIME_WRITE_ALLOW_LIST, classifyControl, isRuntimeWritable } from './config-registry';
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
