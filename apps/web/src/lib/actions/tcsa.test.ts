import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/business', () => ({ getActiveBusiness: vi.fn(async () => ({ id: 'b1', defaultCurrency: 'USD' })) }));
const apiFetch = vi.fn();
vi.mock('@/lib/api-client', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a), ApiError: class ApiError extends Error { constructor(message: string, public status: number, public code?: string) { super(message); } } }));
vi.mock('@/lib/customer-api-client', () => ({ customerApiFetch: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/rethrow-control-flow', () => ({ rethrowControlFlow: vi.fn() }));

import { publishCampaignAction, toMinorUnits } from './tcsa';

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
