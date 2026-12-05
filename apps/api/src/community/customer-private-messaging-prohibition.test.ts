import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * COM-LIVE-22 (Owner ruling 2026-12-05): STANDING ARCHITECTURAL RESTRICTION. Customer-to-customer private communication is prohibited: no direct messages, private inbox, private
 * conversations, group chats, file transfer, private communication requests or contact-information discovery between customers. These static guards read files only and fail
 * if the data model or the routes ever allow a customer to address another customer. They do not rely on hidden buttons; the constraint is structural (every conversation is
 * between exactly one business and one customer) and checked here at the schema, route and navigation levels. Authorized channels (B2B inquiries and partnership messaging,
 * business-to-customer messaging, platform support) are unaffected and are asserted to still exist.
 */
const SRC = join(dirname(fileURLToPath(import.meta.url)), '..');
const WEB = join(SRC, '..', '..', 'web', 'src');
const read = (p: string) => readFileSync(p, 'utf8');
const walk = (dir: string, out: string[] = []): string[] => {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.next') continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
};

describe('COM-LIVE-22 customer-to-customer private messaging is structurally impossible', () => {
  it('a conversation is exactly one business and one customer (no second customer participant)', () => {
    const conv = read(join(SRC, 'db/schema/conversations.ts'));
    expect(conv).toMatch(/customerId:\s*uuid\('customer_id'\)/);
    expect(conv).toMatch(/businessId:\s*uuid\('business_id'\)/);
    expect(conv).not.toMatch(/(recipient|sender|other|peer|participant|second|target)_?customer|customer_?(a|b|two|2)_id|participants?\b|member_?ids?/i);
    const msg = read(join(SRC, 'db/schema/messages.ts'));
    expect(msg).not.toMatch(/(recipient|target|to)_?customer/i);
  });

  it('no schema table models customer direct messages, customer threads, group chats or customer-to-customer requests', () => {
    const names = walk(join(SRC, 'db/schema')).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
      .flatMap((f) => [...read(f).matchAll(/pgTable\(\s*'([a-z0-9_]+)'/g)].map((m) => m[1]!));
    expect(names.length).toBeGreaterThan(50);
    for (const n of names) expect(n, n).not.toMatch(/customer_(direct_)?(messages?|conversations?|threads?|chats?|inbox|dm)|direct_messages?|group_chats?|chat_rooms?|dm_|message_requests?|friend/i);
  });

  it('the customer messaging routes address a BUSINESS only, never another customer', () => {
    const routes = read(join(SRC, 'messaging/messaging-customer.routes.ts'));
    const paths = [...routes.matchAll(/messagingCustomerRoutes\.(?:get|post|put|patch|delete)\('([^']+)'/g)].map((m) => m[1]!);
    expect(paths.length).toBeGreaterThan(3);
    for (const p of paths) {
      expect(p, p).not.toMatch(/:customerId|:peerId|:userId|\/customers?\b/);
      if (p.includes(':')) expect(p, p).toMatch(/^\/conversations\/:businessId(\/|$)/);
    }
  });

  it('no registered API route exposes customer direct messaging, customer inbox or customer contact discovery', () => {
    const index = read(join(SRC, 'index.ts'));
    const mounts = [...index.matchAll(/api\.route\('([^']+)'/g)].map((m) => m[1]!);
    for (const m of mounts) expect(m, m).not.toMatch(/direct-messages?|\/dm\b|customer-messages?|customer-inbox|customer-chat|group-chat|friends?\b|contact-discovery|find-customers?/i);
    const routeFiles = walk(SRC).filter((f) => /\.routes\.ts$/.test(f));
    for (const f of routeFiles) {
      const text = read(f);
      for (const m of text.matchAll(/routes?\.(?:get|post|put|patch|delete)\('([^']+)'/gi)) {
        expect(`${f.replace(SRC, '')} ${m[1]}`).not.toMatch(/direct-messages?|\/dm\b|customer-inbox|group-chat|contact-discovery|message-request/i);
      }
    }
  });

  it('the web app has no customer inbox or direct-message destination', () => {
    const dirs = walk(join(WEB, 'app')).filter((f) => /(page|route)\.tsx?$/.test(f)).map((f) => f.replace(WEB, ''));
    for (const d of dirs) {
      if (!d.includes('/loyalty/') && !d.includes('/community')) continue;
      expect(d, d).not.toMatch(/\/(dm|direct|direct-messages?|chat|inbox|friends)(\/|$)/i);
    }
  });

  it('follow and Community profile schemas carry no private-contact or messaging fields', () => {
    for (const f of ['db/schema/network-posts.ts', 'db/schema/community-social.ts', 'db/schema/community-customer-posts.ts', 'db/schema/community-likes.ts', 'db/schema/community-comments.ts', 'db/schema/community-reports.ts', 'db/schema/community-reshares.ts', 'db/schema/community-reviews.ts', 'db/schema/community-review-responses.ts', 'db/schema/community-customer-media.ts', 'db/schema/community-journey-shares.ts']) {
      const text = read(join(SRC, f));
      expect(text).not.toMatch(/message_?access|can_?message|allow_?dm|accept_?messages|private_?message/i);
    }
  });

  it('COM-LIVE profile, follow, block and post tables hold no contact data and no recipient column', () => {
    for (const f of ['db/schema/community-social.ts', 'db/schema/community-customer-posts.ts', 'db/schema/community-likes.ts', 'db/schema/community-comments.ts', 'db/schema/community-reports.ts', 'db/schema/community-reshares.ts', 'db/schema/community-reviews.ts', 'db/schema/community-review-responses.ts', 'db/schema/community-customer-media.ts', 'db/schema/community-journey-shares.ts']) {
      const cols = [...read(join(SRC, f)).matchAll(/(?:uuid|text|boolean|timestamp|integer)\('([a-z_]+)'/g)].map((m) => m[1]!);
      expect(cols.length, f).toBeGreaterThan(0);
      for (const c of cols) expect(c, `${f} ${c}`).not.toMatch(/phone|email|birthday|full_name|address|recipient|receiver|thread|conversation/i);
    }
  });

  it('the new customer social and post routes expose only the permitted interactions', () => {
    for (const f of ['community/community-social.routes.ts', 'community/community-customer-posts.routes.ts', 'community/community-interactions.routes.ts', 'community/community-reviews.routes.ts', 'community/community-review-responses.routes.ts', 'community/community-customer-media.routes.ts', 'community/community-notifications.routes.ts', 'tentaship-badges/community-journeys.routes.ts', 'community/community-platform-feedback.routes.ts', 'platform/community-customer-media-moderation.routes.ts', 'platform/community-customer-post-moderation.routes.ts']) {
      const text = read(join(SRC, f));
      expect(text, f).not.toMatch(/['"`]\/?(messages?|inbox|chat|conversations?|contacts?|dm)\b/i);
    }
  });

  it('authorized channels still exist: B2B partnership messaging, business-customer messaging and the platform messaging policy', () => {
    expect(read(join(SRC, 'db/schema/b2b-activities.ts'))).toMatch(/'b2b_messages'/);
    expect(read(join(SRC, 'messaging/messaging.routes.ts'))).toMatch(/messagingRoutes\.post\('\/conversations'/);
    expect(read(join(SRC, 'index.ts'))).toMatch(/api\.route\('\/messaging\/me', messagingCustomerRoutes\)/);
    expect(read(join(SRC, 'index.ts'))).toMatch(/platform\/messaging-policy/);
  });
});
