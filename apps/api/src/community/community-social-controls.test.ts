import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { COMMUNITY_SOCIAL_CONTROLS, communitySocialStatus, isCommunitySocialEnabled, type CommunitySocialEnv } from './community-social-controls';

const allOn = (): CommunitySocialEnv => ({ NETWORK_FEED_ENABLED: 'true', ...Object.fromEntries(COMMUNITY_SOCIAL_CONTROLS.map((c) => [c.key, 'true'])) });

describe('COM-LIVE-01 independent social controls', () => {
  it('every capability is closed by default', () => {
    expect(Object.values(communitySocialStatus({}))).toEqual(COMMUNITY_SOCIAL_CONTROLS.map(() => false));
    expect(Object.values(communitySocialStatus({ NETWORK_FEED_ENABLED: 'true' }))).toEqual(COMMUNITY_SOCIAL_CONTROLS.map(() => false));
  });
  it('the Feed switch alone never opens any social capability', () => {
    for (const c of COMMUNITY_SOCIAL_CONTROLS) expect(isCommunitySocialEnabled({ NETWORK_FEED_ENABLED: 'true' }, c.area), c.area).toBe(false);
  });
  it('only the exact string "true" opens a control', () => {
    for (const bad of ['TRUE', 'True', '1', 'yes', ' true', 'true ', '', 'false']) {
      expect(communitySocialStatus({ ...allOn(), COMMUNITY_CUSTOMER_POSTS_ENABLED: bad }).customer_posts, bad).toBe(false);
    }
    expect(communitySocialStatus(allOn()).customer_posts).toBe(true);
  });
  it('each control is independent: opening one never opens another', () => {
    for (const c of COMMUNITY_SOCIAL_CONTROLS) {
      const status = communitySocialStatus({ NETWORK_FEED_ENABLED: 'true', [c.key]: 'true' });
      expect(Object.entries(status).filter(([, v]) => v).map(([k]) => k), c.key).toEqual([c.area]);
    }
  });
  it('feed surfaces need the Feed as well; reviews and platform feedback do not', () => {
    const noFeed = Object.fromEntries(COMMUNITY_SOCIAL_CONTROLS.map((c) => [c.key, 'true'])) as CommunitySocialEnv;
    const s = communitySocialStatus(noFeed);
    expect(s.reviews).toBe(true);
    expect(s.platform_feedback).toBe(true);
    for (const a of ['profiles_discovery', 'customer_following', 'customer_posts', 'interactions', 'customer_media'] as const) expect(s[a], a).toBe(false);
  });
  it('an unknown capability is closed', () => {
    expect(isCommunitySocialEnabled(allOn(), 'private_messaging' as never)).toBe(false);
  });
  it('there is no control for customer private messaging, and the declared controls match the environment type', () => {
    expect(COMMUNITY_SOCIAL_CONTROLS.some((c) => /MESSAG|INBOX|CHAT|DM/i.test(c.key))).toBe(false);
    const env = readFileSync(join(process.cwd(), 'src/config/env.ts'), 'utf8');
    for (const c of COMMUNITY_SOCIAL_CONTROLS) expect(env, c.key).toContain(c.key);
  });
});
