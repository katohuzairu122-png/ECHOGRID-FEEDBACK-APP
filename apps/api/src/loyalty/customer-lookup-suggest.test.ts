import { describe, expect, it, vi } from 'vitest';
import { CustomerLookupService, LOOKUP_AUDIT_SUGGEST, LOOKUP_SUGGEST_LIMIT } from './customer-lookup.service';
import { verifyCustomerLookupToken } from './customer-lookup-token';
import { LOOKUP_CANDIDATE_LIMIT, lookupCandidatesSchema } from '@echo-grid-feedback/shared-types';

const SECRET = 'suggest-test-secret';
const BUSINESS = crypto.randomUUID();
const STAFF = crypto.randomUUID();
const NOW = Date.UTC(2026, 11, 24, 12, 0, 0);

function build(rows: Array<{ id: string; phone: string | null; fullName: string | null }>, used = 0) {
  const audit: Array<Record<string, unknown>> = [];
  const listActiveByPhonePrefix = vi.fn(async (_b: string, _p: string, limit: number) => rows.slice(0, limit));
  const repos = {
    customerMemberships: { listActiveByPhonePrefix },
    auditLog: { countSince: vi.fn(async () => used), record: vi.fn(async (r: Record<string, unknown>) => void audit.push(r)) },
  };
  const service = new CustomerLookupService(repos as never, { QR_TOKEN_SECRET: SECRET, QR_TOKEN_SECRET_PREVIOUS: undefined }, () => NOW);
  return { service, audit, listActiveByPhonePrefix };
}
const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: crypto.randomUUID(), phone: `+25670012345${i}`, fullName: `Member${i} Family` }));

describe('HFR-11-R02 progressive recognition', () => {
  it('requires a normalized prefix of at least seven digits', () => {
    for (const bad of ['', '+1234', '+123456', '1234567', '+0234567', '+12345678901234567', '+1234567; DROP', '+1234567%']) {
      expect(lookupCandidatesSchema.safeParse({ prefix: bad }).success, bad).toBe(false);
    }
    expect(lookupCandidatesSchema.safeParse({ prefix: '+2567001' }).success).toBe(true);
    expect(lookupCandidatesSchema.safeParse({ prefix: '+2567001', extra: 1 }).success).toBe(false);
  });

  it('returns masked first-name candidates, capped, each with a handle bound to the staff user and business', async () => {
    const { service, listActiveByPhonePrefix } = build(rows(9));
    const out = await service.suggest({ prefix: '+2567001', businessId: BUSINESS, staffUserId: STAFF });
    expect(out).toHaveLength(LOOKUP_CANDIDATE_LIMIT);
    expect(listActiveByPhonePrefix).toHaveBeenCalledWith(BUSINESS, '+2567001', LOOKUP_CANDIDATE_LIMIT);
    for (const c of out) {
      expect(c.displayName).toMatch(/^Member\d$/);
      expect(c.phoneMasked).toMatch(/^\+•+\d{4}$/);
      expect(Object.keys(c).sort()).toEqual(['displayName', 'handle', 'phoneMasked']);
      const payload = await verifyCustomerLookupToken(c.handle, SECRET);
      expect(payload.bid).toBe(BUSINESS);
      expect(payload.uid).toBe(STAFF);
    }
  });

  it('never exposes a raw phone, name beyond the first, or customer id in the result', async () => {
    const { service } = build(rows(2));
    const text = JSON.stringify(await service.suggest({ prefix: '+2567001', businessId: BUSINESS, staffUserId: STAFF }));
    expect(text).not.toContain('+25670012345');
    expect(text).not.toContain('Family');
  });

  it('is empty (not an error) when nothing matches, so no existence signal beyond this business', async () => {
    const { service } = build([]);
    expect(await service.suggest({ prefix: '+2567001', businessId: BUSINESS, staffUserId: STAFF })).toEqual([]);
  });

  it('audits every query with a keyed hash of the prefix and never the number', async () => {
    const { service, audit } = build(rows(3));
    await service.suggest({ prefix: '+2567001', businessId: BUSINESS, staffUserId: STAFF });
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: LOOKUP_AUDIT_SUGGEST, businessId: BUSINESS, actorUserId: STAFF });
    expect(JSON.stringify(audit[0])).not.toContain('+2567001');
    expect((audit[0] as { metadata: { results: number } }).metadata.results).toBe(3);
  });

  it('throttles a staff user past the window limit before touching the member data', async () => {
    const { service, listActiveByPhonePrefix } = build(rows(3), LOOKUP_SUGGEST_LIMIT);
    await expect(service.suggest({ prefix: '+2567001', businessId: BUSINESS, staffUserId: STAFF })).rejects.toMatchObject({ status: 429, code: 'LOOKUP_THROTTLED' });
    expect(listActiveByPhonePrefix).not.toHaveBeenCalled();
  });
});
