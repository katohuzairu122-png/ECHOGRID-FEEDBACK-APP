import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * B2B-EXT-12: the Business Network controls are "true" in the API STAGING vars table only. Production, the default block, local and mail-receiver
 * configuration keep them absent, and the retired prize-era controls are untouched.
 */
const root = join(process.cwd(), '../..');
const read = (f: string) => readFileSync(join(root, f), 'utf8');
const stagingOf = (t: string) => /\[env\.staging\.vars\][\s\S]*?(?=\n\[)/.exec(t)?.[0] ?? '';
const KEYS = ['B2B_CATALOGUE_ENABLED', 'B2B_INQUIRIES_ENABLED', 'B2B_TERMS_ACTIVATION_ENABLED']; // the third: TSL-B2B-RECON-04 Block 03, staging only

describe('B2B-EXT-12 staging-only activation scope', () => {
  it('API: exactly "true" in staging vars, absent everywhere else', () => {
    const api = read('apps/api/wrangler.toml'); const st = stagingOf(api);
    for (const k of KEYS) { expect(st).toMatch(new RegExp(`^${k} = "true"$`, 'm')); expect(api.replace(st, '').includes(k), k).toBe(false); }
  });
  it('no other committed Worker config carries them', () => {
    for (const f of ['apps/api/wrangler.workers-local.toml', 'apps/mail-receiver/wrangler.toml', 'apps/web/wrangler.toml']) for (const k of KEYS) expect(read(f).includes(k), `${k} in ${f}`).toBe(false);
  });
});
