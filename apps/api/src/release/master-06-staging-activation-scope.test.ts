import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * MASTER-06: the four newly activated controls are "true" in the STAGING vars tables only. Production and every other committed config keep them absent, and the retired
 * prize-era / regulated controls stay "false" or absent everywhere (no prize, payment or settlement functionality is reactivated by configuration).
 */
const root = join(process.cwd(), '../..');
const read = (f: string) => readFileSync(join(root, f), 'utf8');
const stagingOf = (t: string) => /\[env\.staging\.vars\][\s\S]*?(?=\n\[)/.exec(t)?.[0] ?? '';
const API_KEYS = ['QUALITY_REPORTS_ENABLED', 'TRANSLATION_GOVERNANCE_ENABLED', 'CUSTOMER_APPEALS_ENABLED', 'TENTASHIP_SHUFFLE_DISCOVERY_ENABLED'];
const WEB_KEYS = ['QUALITY_REPORTS_ENABLED', 'TRANSLATION_GOVERNANCE_ENABLED'];
// Owner instruction 2026-12-22: Report an issue (QUALITY_REPORTS_ENABLED) is also "true" in the default (production) vars; every other control stays staging-only.
const PRODUCTION_ALSO = new Set(['QUALITY_REPORTS_ENABLED']);
const defaultVarsOf = (t: string) => /^\[vars\][\s\S]*?(?=\n\[)/m.exec(t)?.[0] ?? '';

describe('MASTER-06 staging-only activation scope', () => {
  it('API: exactly "true" in staging vars, absent everywhere else', () => {
    const api = read('apps/api/wrangler.toml'); const st = stagingOf(api);
    for (const k of API_KEYS) { expect(st).toMatch(new RegExp(`^${k} = "true"$`, 'm')); if (PRODUCTION_ALSO.has(k)) expect(defaultVarsOf(api)).toMatch(new RegExp(`^${k} = "true"$`, 'm')); else expect(api.replace(st, '').includes(k), k).toBe(false); }
  });
  it('web: the two web-read controls are "true" in staging vars (translation governance there only)', () => {
    const web = read('apps/web/wrangler.toml'); const st = stagingOf(web);
    for (const k of WEB_KEYS) { expect(st).toMatch(new RegExp(`^${k} = "true"$`, 'm')); if (PRODUCTION_ALSO.has(k)) expect(defaultVarsOf(web)).toMatch(new RegExp(`^${k} = "true"$`, 'm')); else expect(web.replace(st, '').includes(k), k).toBe(false); }
  });
  it('no other committed Worker config carries them', () => {
    for (const f of ['apps/api/wrangler.workers-local.toml', 'apps/mail-receiver/wrangler.toml']) for (const k of API_KEYS) expect(read(f).includes(k), `${k} in ${f}`).toBe(false);
  });
  it('the retired prize-era controls are "false" in every API config block and no payment or settlement control exists', () => {
    const api = read('apps/api/wrangler.toml');
    for (const k of ['TENTASHIP_BADGES_ENABLED', 'TENTASHIP_SHUFFLE_ENABLED', 'TENTASHIP_DROPS_ENABLED']) {
      const vals = [...api.matchAll(new RegExp(`^${k} = "([^"]*)"`, 'gm'))].map((m) => m[1]);
      expect(vals.length, k).toBeGreaterThanOrEqual(2);
      expect(vals.every((v) => v === 'false'), k).toBe(true);
    }
    expect(api).not.toMatch(/^(?:PAYMENT|SETTLEMENT|STRIPE|WALLET|PAYOUT)[A-Z_]*_ENABLED\s*=\s*"true"/m);
  });
});
