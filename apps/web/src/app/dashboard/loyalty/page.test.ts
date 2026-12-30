import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ business: vi.fn(), gate: vi.fn(), access: vi.fn(), configure: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: (to: string): never => { throw new Error(`REDIRECT:${to}`); } }));
vi.mock('@/lib/business', () => ({ getActiveBusiness: m.business }));
vi.mock('@/lib/workspace-guard', () => ({ managementGate: m.gate }));
vi.mock('@/lib/permissions', () => ({ getMyAccess: m.access, canConfigureProgramme: m.configure }));

import LoyaltyEntryPage from './page';

const target = async () => LoyaltyEntryPage().then(() => null, (e: Error) => e.message);

describe('Loyalty entry: tapping Loyalty lands on the programme', () => {
  beforeEach(() => { m.business.mockResolvedValue({ id: 'b1' }); m.gate.mockResolvedValue(null); m.access.mockResolvedValue({}); m.configure.mockReturnValue(true); });

  it('goes to the programme page (set-up when none, the live programme when set) for people who configure programmes', async () => {
    expect(await target()).toBe('REDIRECT:/dashboard/loyalty/programme');
  });
  it('shows the customer accounts to staff who may not configure programmes', async () => {
    m.configure.mockReturnValue(false);
    expect(await target()).toBe('REDIRECT:/dashboard/loyalty/accounts');
  });
  it('keeps onboarding with no business, and returns the gate result unchanged', async () => {
    m.business.mockResolvedValue(null);
    expect(await target()).toBe('REDIRECT:/dashboard');
    m.business.mockResolvedValue({ id: 'b1' }); m.gate.mockResolvedValue('blocked');
    expect(await LoyaltyEntryPage()).toBe('blocked');
  });
});
