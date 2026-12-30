import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ business: vi.fn(), gate: vi.fn(), access: vi.fn(), configure: vi.fn(), api: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/api-client', () => ({ apiFetch: m.api }));
vi.mock('next/navigation', () => ({ redirect: (to: string): never => { throw new Error(`REDIRECT:${to}`); } }));
vi.mock('@/lib/business', () => ({ getActiveBusiness: m.business }));
vi.mock('@/lib/workspace-guard', () => ({ managementGate: m.gate }));
vi.mock('@/lib/permissions', () => ({ getMyAccess: m.access, canConfigureProgramme: m.configure, canReversePurchase: () => false, classifyWorkspace: () => 'management' }));
vi.mock('@/lib/session', () => ({ isImpersonating: async () => false }));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key, getFormatter: async () => ({}) }));
vi.mock('./business-activation-guide', () => ({ loadBusinessActivationGuide: async () => null }));

import LoyaltyEntryPage from './page';
import LoyaltyOverviewPage from './overview/page';

describe('Loyalty entry: direct dashboard, no programme-data redirect', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.business.mockResolvedValue({ id: 'b1' });
    m.gate.mockResolvedValue(null);
    m.access.mockResolvedValue({ known: true, permissions: new Set(['loyalty:accounts:view']) });
    m.configure.mockReturnValue(true);
  });
  it('renders the same authorized overview at both addresses, without awaiting optional reads', async () => {
    expect(LoyaltyEntryPage).toBe(LoyaltyOverviewPage);
    const page = await LoyaltyEntryPage();
    expect(page).toMatchObject({ props: { 'data-testid': 'loyalty-overview' } });
    expect(m.api).not.toHaveBeenCalled();
  });
  it('allows an accounts-only manager to see the overview without reading programmes', async () => {
    m.configure.mockReturnValue(false);
    expect(await LoyaltyEntryPage()).toMatchObject({ props: { 'data-testid': 'loyalty-overview' } });
    expect(m.api).not.toHaveBeenCalled();
  });
  it('keeps onboarding and the existing management gate; refuses an account without the needed permission', async () => {
    m.business.mockResolvedValue(null);
    await expect(LoyaltyEntryPage()).rejects.toThrow('REDIRECT:/dashboard');
    m.business.mockResolvedValue({ id: 'b1' }); m.gate.mockResolvedValue('blocked');
    expect(await LoyaltyEntryPage()).toBe('blocked');
    m.gate.mockResolvedValue(null);
    m.access.mockResolvedValue({ known: true, permissions: new Set() });
    expect(await LoyaltyEntryPage()).toMatchObject({ props: { variant: 'forbidden' } });
    expect(m.api).not.toHaveBeenCalled();
  });
});
