import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/business', () => ({ getActiveBusiness: vi.fn(async () => ({ id: 'b1', defaultCurrency: 'USD' })) }));
const apiFetch = vi.fn();
vi.mock('@/lib/api-client', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a), ApiError: class ApiError extends Error { constructor(message: string, public status: number, public code?: string) { super(message); } } }));
const customer = vi.fn();
vi.mock('@/lib/customer-api-client', () => ({ customerApiFetch: (...a: unknown[]) => customer(...a) }));
vi.mock('@/lib/legal/legal-acceptance-api', () => ({ legalLocale: vi.fn(async () => 'en') }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/rethrow-control-flow', () => ({ rethrowControlFlow: vi.fn() }));

import { joinOfferAction, offerJoinDisclosureAction, publishCampaignAction, toMinorUnits } from './tcsa';

const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const base = { template: 'referral', reward: '5.00', quantity: '10', maxHeld: '1', starts: '2026-12-24T10:00', ends: '2026-12-31T10:00', count_referral: '3' };

describe('toMinorUnits', () => {
  it('converts exactly and refuses sub-currency digits, zero and junk', async () => {
    expect(await toMinorUnits('5.25', 'USD')).toBe(525);
    expect(await toMinorUnits('5', 'USD')).toBe(500);
    expect(await toMinorUnits('5.255', 'USD')).toBeNull();
    expect(await toMinorUnits('0', 'USD')).toBeNull();
    expect(await toMinorUnits('-1', 'USD')).toBeNull();
    expect(await toMinorUnits('1e3', 'USD')).toBeNull();
  });
});

describe('publishCampaignAction', () => {
  it('never sends merchant, funding or campaign id from the client and fixes the audience to members', async () => {
    apiFetch.mockReset().mockResolvedValueOnce([{ id: '11111111-1111-4111-8111-111111111111' }]).mockResolvedValueOnce({ id: 'p', status: 'active' });
    const r = await publishCampaignAction({}, form({ ...base, merchantId: 'evil', funding: 'platform', audience: 'public' }));
    expect(r).toEqual({ ok: true });
    const body = JSON.parse((apiFetch.mock.calls[1]![1] as { body: string }).body);
    expect(body.audience).toBe('business');
    expect(JSON.stringify(body)).not.toMatch(/evil|platform|funding|merchantId/);
    expect(body.campaign.terms.rewardMinor).toBe(500);
    expect(body.campaign.terms.starts).toBe(Date.parse('2026-12-24T10:00:00Z'));
  });
  it('passes only the governed audiences (members, community, network) and falls back to members for anything else', async () => {
    for (const [sent, expected] of [['network', 'network'], ['community', 'community'], ['business', 'business'], ['public', 'business'], ['segment', 'business']] as const) {
      apiFetch.mockReset().mockResolvedValueOnce([{ id: '11111111-1111-4111-8111-111111111111' }]).mockResolvedValueOnce({ id: 'p', status: 'pending_review' });
      expect(await publishCampaignAction({}, form({ ...base, audience: sent }))).toEqual({ ok: true });
      expect(JSON.parse((apiFetch.mock.calls[1]![1] as { body: string }).body).audience).toBe(expected);
    }
  });
  it('rejects bad input before any call, and an unknown template', async () => {
    apiFetch.mockReset();
    expect(await publishCampaignAction({}, form({ ...base, reward: '5.001' }))).toEqual({ error: 'invalid' });
    expect(await publishCampaignAction({}, form({ ...base, ends: base.starts }))).toEqual({ error: 'invalid' });
    expect(await publishCampaignAction({}, form({ ...base, template: 'combined' }))).toEqual({ error: 'invalid' });
    expect(await publishCampaignAction({}, form({ ...base, template: 'survey', count_survey: '1' }))).toEqual({ error: 'invalid' });
    expect(apiFetch).not.toHaveBeenCalled();
  });
  it('maps an entitlement refusal and an outage distinctly', async () => {
    const { ApiError } = await import('@/lib/api-client');
    apiFetch.mockReset().mockResolvedValueOnce([{ id: 'x' }]).mockRejectedValueOnce(new ApiError('no', 403, 'ENTITLEMENT_REQUIRED'));
    expect(await publishCampaignAction({}, form(base))).toEqual({ error: 'entitlement' });
    apiFetch.mockReset().mockResolvedValueOnce([{ id: 'x' }]).mockRejectedValueOnce(new Error('down'));
    expect(await publishCampaignAction({}, form(base))).toEqual({ error: 'unavailable' });
  });
});

describe('publishCampaignAction: native product promotion (TCSA-06-R01)', () => {
  const B1 = '11111111-1111-4111-8111-111111111111'; const B2 = '22222222-2222-4222-8222-222222222222';
  const product = { template: 'product_promotion', productName: 'Beans', productReference: 'SKU-1', regularPrice: '5.00', promoPrice: '3.50', maxPerCustomer: '2', quantity: '20', starts: '2026-12-24T10:00', ends: '2026-12-31T10:00' };
  it('sends exact minor-unit prices and only the chosen branches; never merchant, funding or a client discount figure', async () => {
    apiFetch.mockReset().mockResolvedValueOnce([{ id: B1 }, { id: B2 }]).mockResolvedValueOnce({ id: 'p', status: 'active' });
    const f = form({ ...product, merchantId: 'evil', reward: '99' }); f.append('branchIds', B2); f.append('branchIds', 'not-a-uuid');
    expect(await publishCampaignAction({}, f)).toEqual({ ok: true });
    const body = JSON.parse((apiFetch.mock.calls[1]![1] as { body: string }).body);
    expect(body.campaign.template).toBe('product_promotion');
    expect(body.campaign.terms).toMatchObject({ rewardMinor: 150, quantity: 20, branches: [B2], minRedeemMinor: 0, rules: [{ kind: 'purchase', count: 1 }] });
    expect(body.campaign.terms.product).toEqual({ name: 'Beans', reference: 'SKU-1', regularUnitMinor: 500, promoUnitMinor: 350, maxPerCustomer: 2 });
    expect(JSON.stringify(body)).not.toMatch(/evil|merchantId|funding/);
  });
  it('adds optional survey and referral conditions and rejects a promo price not below the normal price, a per-customer cap above the quantity and an http image', async () => {
    apiFetch.mockReset().mockResolvedValueOnce([{ id: B1 }]).mockResolvedValueOnce({});
    await publishCampaignAction({}, form({ ...product, surveyId: '33333333-3333-4333-8333-333333333333', referralCount: '2' }));
    const rules = JSON.parse((apiFetch.mock.calls[1]![1] as { body: string }).body).campaign.terms.rules;
    expect(rules.map((r: { kind: string }) => r.kind)).toEqual(['purchase', 'survey', 'referral']);
    apiFetch.mockReset();
    for (const bad of [{ promoPrice: '5.00' }, { promoPrice: '6' }, { maxPerCustomer: '21' }, { productImageUrl: 'http://x.test/a.png' }, { productName: ' ' }, { regularPrice: '5.001' }])
      expect(await publishCampaignAction({}, form({ ...product, ...bad }))).toEqual({ error: 'invalid' });
    expect(apiFetch).not.toHaveBeenCalled();
  });
});

describe('TCSA-10 join actions', () => {
  const ID = '11111111-1111-4111-8111-111111111111';
  it('refuse without the literal consent or with a malformed id, before any API call', async () => {
    customer.mockReset();
    expect(await joinOfferAction(ID, false)).toEqual({ error: 'consent' });
    expect(await joinOfferAction('nope', true)).toEqual({ error: 'unavailable' });
    expect(await offerJoinDisclosureAction('nope')).toEqual({ error: 'unavailable' });
    expect(customer).not.toHaveBeenCalled();
  });
  it('sends the consent literal and version, the digest only when well formed, and never a business id', async () => {
    customer.mockReset().mockResolvedValue({});
    const digest = 'a'.repeat(64);
    expect(await joinOfferAction(ID, true, digest)).toEqual({ ok: true });
    const [path, init] = customer.mock.calls[0]!;
    expect(path).toBe(`/customer-tcsa/offers/${ID}/join`);
    const body = JSON.parse((init as { body: string }).body) as Record<string, unknown>;
    expect(body).toMatchObject({ consentAccepted: true, disclosureDigest: digest, locale: 'en' });
    expect(Object.keys(body)).not.toContain('businessId');
    customer.mockClear();
    await joinOfferAction(ID, true, 'not-a-digest');
    expect(Object.keys(JSON.parse((customer.mock.calls[0]![1] as { body: string }).body) as object)).not.toContain('disclosureDigest');
  });
  it('maps a stale disclosure and any other refusal to bounded states', async () => {
    const { ApiError } = await import('@/lib/api-client');
    customer.mockReset().mockRejectedValue(new ApiError('x', 409, 'JOIN_DISCLOSURE_STALE'));
    expect(await joinOfferAction(ID, true, 'a'.repeat(64))).toEqual({ error: 'stale' });
    customer.mockReset().mockRejectedValue(new ApiError('x', 404, 'NOT_FOUND'));
    expect(await joinOfferAction(ID, true)).toEqual({ error: 'unavailable' });
  });
});
