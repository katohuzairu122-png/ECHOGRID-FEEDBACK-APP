import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ business: vi.fn(), gate: vi.fn(), access: vi.fn(), configure: vi.fn(), api: vi.fn() }));
vi.mock('@/lib/api-client', () => ({ apiFetch: m.api }));
vi.mock('next/navigation', () => ({ redirect: (to: string): never => { throw new Error(`REDIRECT:${to}`); } }));
vi.mock('@/lib/business', () => ({ getActiveBusiness: m.business }));
vi.mock('@/lib/workspace-guard', () => ({ managementGate: m.gate }));
vi.mock('@/lib/permissions', () => ({ getMyAccess: m.access, canConfigureProgramme: m.configure }));

import LoyaltyEntryPage from './page';

const target = async () => LoyaltyEntryPage().then(() => null, (e: Error) => e.message);

describe('Loyalty entry: set-up lands on the programme, a finished set-up on the Card tab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.business.mockResolvedValue({ id: 'b1' }); m.gate.mockResolvedValue(null); m.access.mockResolvedValue({}); m.configure.mockReturnValue(true);
    m.api.mockResolvedValue({ programmes: [] });
  });

  it('lands on the programme page to select and configure one while no programme is active', async () => {
    expect(await target()).toBe('REDIRECT:/dashboard/loyalty/programme');
    m.api.mockResolvedValue({ programmes: [{ status: 'draft' }, { status: 'retired' }] });
    expect(await target()).toBe('REDIRECT:/dashboard/loyalty/programme');
  });
  it('lands on the Card tab once a programme is active', async () => {
    m.api.mockResolvedValue({ programmes: [{ status: 'draft' }, { status: 'active' }] });
    expect(await target()).toBe('REDIRECT:/dashboard/loyalty/card');
  });
  it('falls back to the programme page when the programme state cannot be read', async () => {
    m.api.mockRejectedValue(new Error('unavailable'));
    expect(await target()).toBe('REDIRECT:/dashboard/loyalty/programme');
  });
  it('shows the customer accounts to staff who may not configure programmes', async () => {
    m.configure.mockReturnValue(false);
    expect(await target()).toBe('REDIRECT:/dashboard/loyalty/accounts');
    expect(m.api).not.toHaveBeenCalled();
  });
  it('keeps onboarding with no business, and returns the gate result unchanged', async () => {
    m.business.mockResolvedValue(null);
    expect(await target()).toBe('REDIRECT:/dashboard');
    m.business.mockResolvedValue({ id: 'b1' }); m.gate.mockResolvedValue('blocked');
    expect(await LoyaltyEntryPage()).toBe('blocked');
  });
});
