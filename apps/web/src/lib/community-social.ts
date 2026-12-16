import 'server-only';
import { createHash } from 'node:crypto';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { ApiError } from './api-error';
import { CUSTOMER_TOKEN_COOKIE } from './customer-cookies';
import { customerApiFetch } from './customer-api-client';
import { rethrowControlFlow } from './rethrow-control-flow';

/** COM-LIVE web: read side of the controlled social network. Every read is the session customer's own view; a 404 means the control is off (the section then does not exist). */
export type Loaded<T> = { status: 'ready'; data: T } | { status: 'off' } | { status: 'unavailable' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const str = (v: unknown, max: number): string => (typeof v === 'string' && v.length <= max ? v : '');

export type PersonDto = { customerId: string; displayName: string; bio: string | null; viewerFollows: boolean; isSelf: boolean };
export type OwnProfile = { displayName: string | null; bio: string | null; discoverable: boolean };
export type NotificationItem = { id: string; kind: string; actorName: string | null; subjectKind: string | null; subjectHandle: string | null; outcome: string | null; read: boolean; createdAt: string };
export type NotificationPref = { kind: string; enabled: boolean; locked: boolean };
export type JourneyItem = { awardId: string; name: string; description: string | null; shared: boolean };
export type CommentItem = { handle: string; authorName: string; body: string; mine: boolean; createdAt: string };
export type ConnectionDto = { customerId: string; displayName: string | null };
export type OwnPostItem = { handle: string; kind: string; state: string; body: string; editableUntil: string | null };
type Paged<T> = { items: T[]; nextCursor: string | null };
const CURSOR = /^[A-Za-z0-9_-]{1,300}$/;
/** A cursor from the address bar is passed on only when it has the shape the API issues. */
export const safeCursor = (v: unknown): string | undefined => (typeof v === 'string' && CURSOR.test(v) ? v : undefined);
const cursorParam = (cursor?: string) => (cursor && CURSOR.test(cursor) ? `&cursor=${cursor}` : '');

async function load<T>(path: string, parse: (raw: unknown) => T): Promise<Loaded<T>> {
  try {
    return { status: 'ready', data: parse(await customerApiFetch<unknown>(path, { cache: 'no-store' })) };
  } catch (error) {
    rethrowControlFlow(error);
    if (error instanceof ApiError && (error.status === 404 || error.status === 403)) return { status: 'off' };
    return { status: 'unavailable' };
  }
}

/**
 * MEDIA-02B: availability of ONE Community capability, read from that capability's own endpoint (never inferred from another capability).
 * 404 = its control is closed (hide it); 403 = the control is open but this account is not yet eligible (show it; the destination explains);
 * anything else = a transient failure (keep it visible: a failing service must never hide an available feature).
 */
export type Capability = 'open' | 'off' | 'ineligible' | 'unavailable';
async function probe(path: string): Promise<Capability> {
  try {
    await customerApiFetch<unknown>(path, { cache: 'no-store' });
    return 'open';
  } catch (error) {
    rethrowControlFlow(error);
    if (error instanceof ApiError) return error.status === 404 ? 'off' : error.status === 403 ? 'ineligible' : 'unavailable';
    return 'unavailable';
  }
}
export type CommunityCapabilities = { people: Capability; compose: Capability; notifications: Capability; journeys: Capability };
/**
 * The probes are presentation only (authorization stays in each endpoint) and the per-customer API limit counts every one of them, so a short per-customer
 * memo keeps navigation from spending that budget: at most four probe calls per customer per CAPABILITY_TTL_MS, shared by the layout and the Feed page.
 * The key is a hash of the session token (never stored or logged); a control or eligibility change shows in the navigation within the TTL.
 */
const CAPABILITY_TTL_MS = 30_000;
const CAPABILITY_MAX = 500;
const capabilityMemo = new Map<string, { at: number; value: CommunityCapabilities }>();
const probeAll = async (): Promise<CommunityCapabilities> => {
  const [people, compose, notifications, journeys] = await Promise.all([
    probe('/community/social/profile'), probe('/community/posts/mine'), probe('/community/notifications/unread-count'), probe('/community/journeys/mine?locale=en'),
  ]);
  return { people, compose, notifications, journeys };
};
export const getCommunityCapabilities = cache(async (): Promise<CommunityCapabilities> => {
  const token = (await cookies()).get(CUSTOMER_TOKEN_COOKIE)?.value;
  if (!token) return probeAll();
  const key = createHash('sha256').update(token).digest('hex');
  const hit = capabilityMemo.get(key);
  if (hit && Date.now() - hit.at < CAPABILITY_TTL_MS) return hit.value;
  const value = await probeAll();
  // A failed probe is transient: do not memoize it, so a recovered service shows on the next navigation.
  if (Object.values(value).every((c) => c !== 'unavailable')) {
    if (capabilityMemo.size >= CAPABILITY_MAX) capabilityMemo.delete(capabilityMemo.keys().next().value as string);
    capabilityMemo.set(key, { at: Date.now(), value });
  }
  return value;
});

const people = (raw: unknown): { items: PersonDto[]; nextCursor: string | null } => {
  const r = raw as { items?: unknown[]; nextCursor?: unknown } | null;
  if (!r || !Array.isArray(r.items) || r.items.length > 50) throw new Error('Invalid people');
  return {
    items: r.items.map((x) => {
      const p = x as Record<string, unknown>;
      if (typeof p.customerId !== 'string' || !UUID.test(p.customerId)) throw new Error('Invalid person');
      return { customerId: p.customerId, displayName: str(p.displayName, 80), bio: typeof p.bio === 'string' ? str(p.bio, 400) : null, viewerFollows: p.viewerFollows === true, isSelf: p.isSelf === true };
    }),
    nextCursor: typeof r.nextCursor === 'string' && /^[A-Za-z0-9_-]{1,300}$/.test(r.nextCursor) ? r.nextCursor : null,
  };
};

export const getOwnProfile = () => load('/community/social/profile', (raw): OwnProfile => {
  const r = raw as Record<string, unknown>;
  return { displayName: typeof r.displayName === 'string' ? str(r.displayName, 80) : null, bio: typeof r.bio === 'string' ? str(r.bio, 400) : null, discoverable: r.discoverable === true };
});
export const searchPeople = (q: string, cursor?: string) => load(`/community/social/search?q=${encodeURIComponent(q.slice(0, 60))}&limit=20${cursorParam(cursor)}`, people);
export const suggestPeople = (cursor?: string) => load(`/community/social/suggestions?limit=12${cursorParam(cursor)}`, people);

const connections = (raw: unknown): Paged<ConnectionDto> => {
  const r = raw as { items?: unknown[]; nextCursor?: unknown } | null;
  if (!r || !Array.isArray(r.items) || r.items.length > 50) throw new Error('Invalid connections');
  return {
    items: r.items.map((x) => {
      const p = x as Record<string, unknown>;
      if (typeof p.customerId !== 'string' || !UUID.test(p.customerId)) throw new Error('Invalid connection');
      return { customerId: p.customerId, displayName: typeof p.displayName === 'string' ? str(p.displayName, 80) || null : null };
    }),
    nextCursor: safeCursor(r.nextCursor) ?? null,
  };
};
export const getFollowing = (cursor?: string) => load(`/community/social/following?limit=20${cursorParam(cursor)}`, connections);
export const getBlocked = (cursor?: string) => load(`/community/social/blocks?limit=20${cursorParam(cursor)}`, connections);

export const getOwnPosts = () => load('/community/posts/mine', (raw): OwnPostItem[] => {
  if (!Array.isArray(raw) || raw.length > 100) throw new Error('Invalid posts');
  return raw.map((x) => {
    const p = x as Record<string, unknown>;
    const handle = typeof p.handle === 'string' && /^[A-Za-z0-9_-]{22}$/.test(p.handle) ? p.handle : null;
    if (!handle) throw new Error('Invalid post');
    const body = typeof p.live_body === 'string' ? p.live_body : typeof p.latest_body === 'string' ? p.latest_body : '';
    const until = typeof p.editable_until === 'string' && !Number.isNaN(Date.parse(p.editable_until)) ? new Date(p.editable_until).toISOString() : null;
    return { handle, kind: str(p.kind, 40), state: str(p.state, 20), body: str(body, 2000), editableUntil: until };
  });
});

export type OwnPostMedia = { postHandle: string; handle: string; state: 'pending' | 'approved' };
export const getOwnPostMedia = () => load('/community/media/mine', (raw): OwnPostMedia[] => {
  if (!Array.isArray(raw) || raw.length > 100) throw new Error('Invalid media list');
  const valid = /^[A-Za-z0-9_-]{22}$/;
  return raw.map((x) => {
    const p = x as Record<string, unknown>;
    if (!p || typeof p.postHandle !== 'string' || !valid.test(p.postHandle) ||
        typeof p.handle !== 'string' || !valid.test(p.handle) ||
        (p.state !== 'pending' && p.state !== 'approved')) throw new Error('Invalid media');
    return { postHandle: p.postHandle, handle: p.handle, state: p.state };
  });
});

export const getNotifications = () => load('/community/notifications?limit=30', (raw): { items: NotificationItem[] } => {
  const r = raw as { items?: unknown[] } | null;
  if (!r || !Array.isArray(r.items) || r.items.length > 50) throw new Error('Invalid notifications');
  return { items: r.items.map((x) => {
    const n = x as Record<string, unknown>;
    if (typeof n.id !== 'string' || !UUID.test(n.id) || typeof n.kind !== 'string') throw new Error('Invalid notification');
    return { id: n.id, kind: n.kind, actorName: typeof n.actorName === 'string' ? str(n.actorName, 80) : null, subjectKind: typeof n.subjectKind === 'string' ? n.subjectKind : null,
      subjectHandle: typeof n.subjectHandle === 'string' ? n.subjectHandle : null, outcome: typeof n.outcome === 'string' ? n.outcome : null, read: n.read === true, createdAt: str(n.createdAt, 40) };
  }) };
});
export const getNotificationPreferences = () => load('/community/notifications/preferences', (raw): NotificationPref[] => {
  const r = raw as { preferences?: unknown[] } | null;
  if (!r || !Array.isArray(r.preferences) || r.preferences.length > 20) throw new Error('Invalid preferences');
  return r.preferences.map((x) => { const p = x as Record<string, unknown>; return { kind: str(p.kind, 40), enabled: p.enabled === true, locked: p.locked === true }; });
});
export const getUnreadCount = () => load('/community/notifications/unread-count', (raw) => Number((raw as { unread?: unknown }).unread) || 0);

export const getJourneys = (locale: string) => load(`/community/journeys/mine?locale=${encodeURIComponent(locale)}`, (raw): JourneyItem[] => {
  if (!Array.isArray(raw) || raw.length > 100) throw new Error('Invalid journeys');
  return raw.map((x) => { const j = x as Record<string, unknown>; if (typeof j.awardId !== 'string' || !UUID.test(j.awardId)) throw new Error('Invalid journey'); return { awardId: j.awardId, name: str(j.name, 120), description: typeof j.description === 'string' ? str(j.description, 400) : null, shared: j.shared === true }; });
});

export const getComments = (postHandle: string, cursor?: string) => load(`/community/interactions/posts/${encodeURIComponent(postHandle)}/comments?limit=20${cursorParam(cursor)}`, (raw): Paged<CommentItem> => {
  const r = raw as { items?: unknown[]; nextCursor?: unknown } | null;
  if (!r || !Array.isArray(r.items) || r.items.length > 50) throw new Error('Invalid comments');
  return {
    items: r.items.map((x) => { const c = x as Record<string, unknown>; return { handle: str(c.handle, 40), authorName: str(c.authorName, 80), body: str(c.body, 1000), mine: c.mine === true, createdAt: str(c.createdAt, 40) }; }),
    nextCursor: safeCursor(r.nextCursor) ?? null,
  };
});
