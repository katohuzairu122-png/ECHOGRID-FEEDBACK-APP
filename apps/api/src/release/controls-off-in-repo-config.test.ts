import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * G10 Cloudflare / deployment-config readiness (READ-ONLY inspection of the repository; no Cloudflare resource is touched): every feature control is absent from every committed Worker config and
 * workflow, so a deployment can never activate Community, Badges, Shuffle or Drops by itself; staging and production are isolated (distinct worker names and Hyperdrive ids).
 */
const root = join(process.cwd(), '../..');
const CONTROLS = ['TENTASHIP_BADGES_ENABLED', 'TENTASHIP_SHUFFLE_ENABLED', 'TENTASHIP_SHUFFLE_DISCOVERY_ENABLED', 'TENTASHIP_DROPS_ENABLED', 'NETWORK_FEED_ENABLED', 'NETWORK_BUSINESS_PUBLISHING_ENABLED', 'NETWORK_BUSINESS_DISTRIBUTION_ENABLED',
  'COMMUNITY_MEMBERSHIP_JOIN_ENABLED', 'COMMUNITY_MEMBERSHIP_REJOIN_ENABLED', 'COMMUNITY_MEMBERSHIP_RESTORE_ENABLED', 'COMMUNITY_MEMBERSHIP_CLEARANCE_ENABLED',
  'COMMUNITY_PROFILES_DISCOVERY_ENABLED', 'COMMUNITY_CUSTOMER_FOLLOWING_ENABLED', 'COMMUNITY_CUSTOMER_POSTS_ENABLED', 'COMMUNITY_INTERACTIONS_ENABLED', 'COMMUNITY_REVIEWS_ENABLED', 'COMMUNITY_CUSTOMER_MEDIA_ENABLED', 'COMMUNITY_PLATFORM_FEEDBACK_ENABLED'];
const configs = [join(root, 'apps/api/wrangler.toml'), join(root, 'apps/api/wrangler.workers-local.toml'), join(root, 'apps/web/wrangler.toml'), join(root, 'apps/mail-receiver/wrangler.toml'), join(root, 'apps/private-stripe-verifier/wrangler.toml')].filter(existsSync);
const workflows = readdirSync(join(root, '.github/workflows')).filter((f) => /\.ya?ml$/.test(f)).map((f) => join(root, '.github/workflows', f));

describe('G10 deployment configuration keeps every feature control off and environments isolated', () => {
  it('no control appears in any committed Worker config or workflow (they are set only by the Owner, outside the repository)', () => {
    // OD-38: the Owner explicitly authorized activating every control in STAGING and PRODUCTION (2026-12-04, no live customers), so the [env.staging.vars] and
    // production [vars] tables of the API and web configs are excluded. Everywhere else (cashier/other environments, other Workers, every workflow) they must be absent.
    const outsideStaging = (text: string) => text.replace(/\[env\.staging\.vars\][\s\S]*?(?=\n\[)/, '').replace(/^\[vars\][\s\S]*?(?=\n\[)/m, '');
    for (const f of [...configs, ...workflows]) { const text = outsideStaging(readFileSync(f, 'utf8')); for (const c of CONTROLS) expect(text.includes(c), `${c} in ${f}`).toBe(false); }
  });
  it('the activation is confined to the staging and production vars tables of the API and web configs', () => {
    for (const f of [join(root, 'apps/api/wrangler.toml'), join(root, 'apps/web/wrangler.toml')]) {
      const text = readFileSync(f, 'utf8');
      const m = /\[env\.staging\.vars\][\s\S]*?(?=\n\[)/.exec(text);
      const v = /^\[vars\][\s\S]*?(?=\n\[)/m.exec(text);
      expect(m, f).not.toBeNull();
      expect(v, f).not.toBeNull();
      expect(text.replace(m![0], '').replace(v![0], '')).not.toMatch(/TENTASHIP_(BADGES|SHUFFLE|SHUFFLE_DISCOVERY|DROPS)_ENABLED|NETWORK_FEED_ENABLED/);
    }
  });
  it('staging and production API Workers are isolated: distinct names and distinct Hyperdrive configurations', () => {
    const t = readFileSync(join(root, 'apps/api/wrangler.toml'), 'utf8');
    const prodName = /^name = "([^"]+)"/m.exec(t)?.[1]; const stagingName = /\[env\.staging\]\s*\nname = "([^"]+)"/.exec(t)?.[1];
    expect(prodName && stagingName && prodName !== stagingName).toBe(true);
    const hd = [...t.matchAll(/\[\[(?:env\.staging\.)?hyperdrive\]\]\s*\nbinding = "HYPERDRIVE"\s*\nid = "([0-9a-f]+)"/g)].map((m) => m[1]);
    expect(hd.length).toBe(2); expect(hd[0]).not.toBe(hd[1]);
  });
});
