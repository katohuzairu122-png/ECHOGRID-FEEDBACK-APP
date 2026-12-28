import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * D12-PRODUCTION-READINESS-R01: the programme-replacement control is explicitly "false" in the production (default) vars, "true" only in staging, and no other committed
 * Worker config enables it. Changing production to "true" needs the Owner's explicit authorisation and must update this test in the same reviewed change.
 */
const api = readFileSync(join(process.cwd(), '../..', 'apps/api/wrangler.toml'), 'utf8');
const section = (re: RegExp) => re.exec(api)?.[0] ?? '';
const defaults = section(/^\[vars\][\s\S]*?(?=\n\[)/m);
const staging = section(/\[env\.staging\.vars\][\s\S]*?(?=\n\[)/);

describe('LOYALTY_TRANSITIONS_ENABLED configuration', () => {
  it('is closed in production and open on staging only', () => {
    expect(defaults).toMatch(/^LOYALTY_TRANSITIONS_ENABLED = "false"$/m);
    expect(defaults).not.toMatch(/LOYALTY_TRANSITIONS_ENABLED = "true"/);
    expect(staging).toMatch(/^LOYALTY_TRANSITIONS_ENABLED = "true"$/m);
    expect(api.match(/^LOYALTY_TRANSITIONS_ENABLED = "true"$/gm)).toHaveLength(1);
  });
  it('the family controls stay undeclared everywhere', () => {
    for (const k of ['REFERRAL_LOYALTY_ENABLED', 'CASHBACK_LOYALTY_ENABLED', 'SUBSCRIPTION_LOYALTY_ENABLED', 'COALITION_LOYALTY_ENABLED']) expect(new RegExp(`^${k}\\s*=`, 'm').test(api), k).toBe(false);
  });
});
