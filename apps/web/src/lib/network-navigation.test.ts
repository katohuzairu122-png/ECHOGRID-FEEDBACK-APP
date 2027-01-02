import { describe, expect, it } from 'vitest';
import { NETWORK_NAV, NETWORK_ROOT, activeNetworkEntry, inNetworkWorkspace, networkEntries, noticeDestination } from './network-navigation';

const id = (path: string) => activeNetworkEntry(path)?.id;

describe('Business Network navigation registry', () => {
  it('lists the eight approved destinations in the approved order, each on its own route', () => {
    expect(NETWORK_NAV.map((e) => e.id)).toEqual(['discover', 'procurement', 'inquiries', 'partnerships', 'collaboration', 'notifications', 'overview', 'settings']);
    expect(new Set(NETWORK_NAV.map((e) => e.href)).size).toBe(8);
    expect(NETWORK_NAV.every((e) => e.href.startsWith(NETWORK_ROOT) && !e.href.includes('#') && !e.href.includes('?'))).toBe(true);
  });
  it('derives the active entry from the route alone, longest match first', () => {
    expect(id('/dashboard/network')).toBe('discover');
    expect(id('/dashboard/network/business/acme')).toBe('discover');
    expect(id('/dashboard/network/catalogue/discover')).toBe('discover');
    expect(id('/dashboard/network/catalogue')).toBe('settings');
    expect(id('/dashboard/network/settings')).toBe('settings');
    expect(id('/dashboard/network/inquiries')).toBe('inquiries');
    expect(id('/dashboard/network/inquiries/3f2b8c1e-0000-4000-8000-000000000001')).toBe('inquiries');
    expect(id('/dashboard/network/3f2b8c1e-0000-4000-8000-000000000001')).toBe('partnerships');
    expect(id('/dashboard/network/partnerships')).toBe('partnerships');
    expect(id('/dashboard/network/procurement')).toBe('procurement');
    expect(id('/dashboard/network/notifications')).toBe('notifications');
    expect(id('/dashboard/network/overview')).toBe('overview');
    expect(id('/dashboard/loyalty')).toBeUndefined();
    expect(id('/dashboard/networking')).toBeUndefined();
  });
  it('shows nothing without the b2b:view permission and every approved destination with it', () => {
    expect(networkEntries(new Set(['loyalty:view']))).toEqual([]);
    expect(networkEntries(new Set(['b2b:view']))).toHaveLength(8);
    expect(networkEntries(['b2b:view']).map((e) => e.id)).toEqual(NETWORK_NAV.map((e) => e.id));
  });
  it('recognises the workspace by its root only', () => {
    expect(inNetworkWorkspace('/dashboard/network')).toBe(true);
    expect(inNetworkWorkspace('/dashboard/network/inquiries')).toBe(true);
    expect(inNetworkWorkspace('/dashboard/networking')).toBe(false);
  });
});

describe('noticeDestination (R01G)', () => {
  it.each(['request_received', 'request_cancelled', 'request_expired', 'partnership_established', 'partnership_terminated', 'proposal_received', 'proposal_responded', 'message_received'])('routes %s to Partnerships', (type) => {
    expect(noticeDestination(type)).toBe('/dashboard/network/partnerships');
  });
  it('gives an unknown type no link instead of a dead one', () => {
    expect(noticeDestination('something_new')).toBeNull();
    expect(noticeDestination('')).toBeNull();
  });
});
