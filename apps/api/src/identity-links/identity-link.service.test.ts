import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '../lib/errors';
import { IdentityLinkService, type IdentityLinkVerifiers } from './identity-link.service';

type Row = { id: string; customerId: string; userId: string; status: 'active' | 'revoked'; linkedVia: string };

function setup() {
  const rows: Row[] = [];
  const links = {
    findActiveForCustomer: async (customerId: string) => rows.find((r) => r.customerId === customerId && r.status === 'active'),
    findActiveForUser: async (userId: string) => rows.find((r) => r.userId === userId && r.status === 'active'),
    create: async (i: { customerId: string; userId: string; linkedVia: 'customer_session' | 'staff_session' }) => {
      const row = { id: `link-${rows.length + 1}`, status: 'active' as const, ...i };
      rows.push(row);
      return row as never;
    },
    revoke: async (id: string) => {
      const r = rows.find((x) => x.id === id && x.status === 'active');
      if (r) r.status = 'revoked';
      return Boolean(r);
    },
  };
  const verify = {
    staff: vi.fn(async (email: string, password: string) => (email === 'biz@example.com' && password === 'biz-pass' ? { userId: 'u1' } : null)),
    customer: vi.fn(async (email: string, password: string) => (email === 'cust@example.com' && password === 'cust-pass' ? { customerId: 'c1' } : null)),
    ownStaff: vi.fn(async (userId: string, password: string) => userId === 'u1' && password === 'biz-pass'),
    ownCustomer: vi.fn(async (customerId: string, password: string) => customerId === 'c1' && password === 'cust-pass'),
  } satisfies IdentityLinkVerifiers;
  const lookups = { userEmail: async () => 'biz@example.com', customerEmail: async () => 'cust@example.com' };
  return { rows, verify, service: new IdentityLinkService(links as unknown as ConstructorParameters<typeof IdentityLinkService>[0], verify, lookups) };
}

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return 'ok';
  } catch (e) {
    return e instanceof AppError ? e.code : 'other';
  }
};

describe('IdentityLinkService (CX-27/30)', () => {
  let s: ReturnType<typeof setup>;
  beforeEach(() => {
    s = setup();
  });

  it('links from a customer session when the business password is re-entered correctly (email normalised)', async () => {
    await s.service.linkFromCustomer({ customerId: 'c1', businessEmail: '  Biz@Example.com ', businessPassword: 'biz-pass' });
    expect(s.rows).toMatchObject([{ customerId: 'c1', userId: 'u1', status: 'active', linkedVia: 'customer_session' }]);
    expect(s.verify.staff).toHaveBeenCalledWith('biz@example.com', 'biz-pass');
  });

  it('links from a business session when the customer password is re-entered correctly', async () => {
    await s.service.linkFromStaff({ userId: 'u1', customerEmail: 'cust@example.com', customerPassword: 'cust-pass' });
    expect(s.rows).toMatchObject([{ customerId: 'c1', userId: 'u1', linkedVia: 'staff_session' }]);
  });

  it('never links without proof of control: a wrong password, an unknown email and a matching email alone are one generic failure', async () => {
    const outcomes = await Promise.all([
      code(s.service.linkFromCustomer({ customerId: 'c1', businessEmail: 'biz@example.com', businessPassword: 'wrong' })),
      code(s.service.linkFromCustomer({ customerId: 'c1', businessEmail: 'nobody@example.com', businessPassword: 'biz-pass' })),
      // Same email as the customer's own, but no business credential was proven.
      code(s.service.linkFromCustomer({ customerId: 'c1', businessEmail: 'cust@example.com', businessPassword: 'cust-pass' })),
      code(s.service.linkFromStaff({ userId: 'u1', customerEmail: 'cust@example.com', customerPassword: 'wrong' })),
    ]);
    expect(new Set(outcomes)).toEqual(new Set(['IDENTITY_LINK_INVALID']));
    expect(s.rows).toHaveLength(0);
  });

  it('allows one active link per customer and per business user', async () => {
    await s.service.linkFromCustomer({ customerId: 'c1', businessEmail: 'biz@example.com', businessPassword: 'biz-pass' });
    expect(await code(s.service.linkFromCustomer({ customerId: 'c1', businessEmail: 'biz@example.com', businessPassword: 'biz-pass' }))).toBe('IDENTITY_LINK_CONFLICT');
    expect(await code(s.service.linkFromStaff({ userId: 'u1', customerEmail: 'cust@example.com', customerPassword: 'cust-pass' }))).toBe('IDENTITY_LINK_CONFLICT');
    expect(s.rows).toHaveLength(1);
  });

  it('shows the other login email only while a link is active', async () => {
    expect(await s.service.statusForCustomer('c1')).toEqual({ linked: false, otherLoginEmail: null });
    await s.service.linkFromCustomer({ customerId: 'c1', businessEmail: 'biz@example.com', businessPassword: 'biz-pass' });
    expect(await s.service.statusForCustomer('c1')).toEqual({ linked: true, otherLoginEmail: 'biz@example.com' });
    expect(await s.service.statusForUser('u1')).toEqual({ linked: true, otherLoginEmail: 'cust@example.com' });
    expect(await s.service.statusForUser('someone-else')).toEqual({ linked: false, otherLoginEmail: null });
  });

  it('unlinking re-asks the signed-in account own password, and only revokes an active link', async () => {
    await s.service.linkFromCustomer({ customerId: 'c1', businessEmail: 'biz@example.com', businessPassword: 'biz-pass' });
    expect(await code(s.service.unlinkFromCustomer({ customerId: 'c1', currentPassword: 'wrong' }))).toBe('IDENTITY_LINK_INVALID');
    expect(s.rows[0]!.status).toBe('active');
    expect(await code(s.service.unlinkFromCustomer({ customerId: 'c1', currentPassword: 'cust-pass' }))).toBe('ok');
    expect(s.rows[0]!.status).toBe('revoked');
    expect(await code(s.service.unlinkFromCustomer({ customerId: 'c1', currentPassword: 'cust-pass' }))).toBe('IDENTITY_LINK_NOT_FOUND');
    expect(await s.service.statusForCustomer('c1')).toEqual({ linked: false, otherLoginEmail: null });
  });

  it('after unlinking, the same two accounts can be linked again as a NEW record (history is kept)', async () => {
    await s.service.linkFromStaff({ userId: 'u1', customerEmail: 'cust@example.com', customerPassword: 'cust-pass' });
    await s.service.unlinkFromStaff({ userId: 'u1', currentPassword: 'biz-pass' });
    await s.service.linkFromStaff({ userId: 'u1', customerEmail: 'cust@example.com', customerPassword: 'cust-pass' });
    expect(s.rows.map((r) => r.status)).toEqual(['revoked', 'active']);
  });
});
