import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** CL-02: PCA_CAPABILITY_ENROLLMENT_ENABLED is active in the staging vars table only; production and every other committed config keep it off. */
const root = join(process.cwd(), '../..');
const KEY = 'PCA_CAPABILITY_ENROLLMENT_ENABLED';

describe('CL-02 partner capability enrollment activation scope', () => {
  const api = readFileSync(join(root, 'apps/api/wrangler.toml'), 'utf8');
  const staging = /\[env\.staging\.vars\][\s\S]*?(?=\n\[)/.exec(api)?.[0] ?? '';
  it('is "true" in the staging vars table', () => {
    expect(staging).toMatch(new RegExp(`^${KEY} = "true"$`, 'm'));
  });
  it('is absent from the production vars table and from everything outside the staging vars table', () => {
    expect(api.replace(staging, '')).not.toContain(KEY);
  });
  it('is absent from every other committed Worker config', () => {
    for (const f of ['apps/api/wrangler.workers-local.toml', 'apps/web/wrangler.toml', 'apps/mail-receiver/wrangler.toml']) {
      expect(readFileSync(join(root, f), 'utf8').includes(KEY), f).toBe(false);
    }
  });
});
