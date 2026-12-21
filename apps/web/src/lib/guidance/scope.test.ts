import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { customerSubject, guidanceScope } from './scope';

const jwt = (payload: object) => ['e30', Buffer.from(JSON.stringify(payload)).toString('base64url'), 'sig'].join('.');

describe('UGS-01A guidance scope', () => {
  it('is opaque and differs by account and business', async () => {
    const a = await guidanceScope('business', 'user-1', 'biz-1');
    expect(a).toMatch(/^[a-f0-9]{64}$/);
    expect(a).not.toContain('user-1');
    expect(await guidanceScope('business', 'user-1', 'biz-2')).not.toBe(a);
    expect(await guidanceScope('business', 'user-2', 'biz-1')).not.toBe(a);
  });

  it('reads the stable customer subject so a refreshed token keeps the same scope', () => {
    expect(customerSubject(jwt({ sub: 'customer-1', iat: 1 }))).toBe('customer-1');
    expect(customerSubject(jwt({ sub: 'customer-1', iat: 2 }))).toBe('customer-1');
    expect(customerSubject(undefined)).toBeUndefined();
    expect(customerSubject('opaque')).toBeUndefined();
    expect(customerSubject('a.%%%.c')).toBeUndefined();
    expect(customerSubject(jwt({ sub: 42 }))).toBeUndefined();
  });
});
