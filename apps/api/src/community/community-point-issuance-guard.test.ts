import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * HFR-11-R04: unauthorised reactivation of Community Point (Network Points) issuance. No committed configuration or workflow may set the control to anything
 * but closed. Opening it is an Owner act made outside the repository's defaults, with a deliberate change to this test and the register.
 */
const root = join(__dirname, '../../../..');
const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\n').filter(Boolean);
const scanned = tracked.filter((f) => /(^|\/)(wrangler\.toml|\.dev\.vars(\.example)?|[^/]+\.ya?ml|[^/]+\.env(\.example)?)$/.test(f) || /^\.github\//.test(f) || /^azure/i.test(f) || /circleci/i.test(f));

describe('Community Point issuance stays closed', () => {
  it('scans real configuration files', () => expect(scanned.length).toBeGreaterThan(3));

  it('no committed configuration, workflow or standby pipeline opens it', () => {
    const offenders = scanned.filter((f) => {
      let text = '';
      try { text = readFileSync(join(root, f), 'utf8'); } catch { return false; }
      return /COMMUNITY_POINT_ISSUANCE_ENABLED\s*[:=]\s*["']?\s*true/i.test(text);
    });
    expect(offenders).toEqual([]);
  });

  it('only the award, adjustment and control modules read the control', () => {
    const readers = execFileSync('git', ['grep', '-l', 'COMMUNITY_POINT_ISSUANCE_ENABLED', '--', 'apps/api/src'], { cwd: root, encoding: 'utf8' })
      .split('\n').filter((f) => f && !f.endsWith('.test.ts')).sort();
    expect(readers).toEqual([
      'apps/api/src/community/community-point-issuance.ts',
      'apps/api/src/config/env.ts',
      'apps/api/src/platform/config-registry.ts',
    ]);
  });
});
