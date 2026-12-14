// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ redirect: (to: string) => { throw new Error(`REDIRECT:${to}`); } }));

import LoyaltyCashiersMoved from './cashiers/page';
import LegacyAccounts from '../cashier/accounts/page';
import LegacyActivity from '../cashier/activity/page';
import LegacyInvitations from '../cashier/invitations/page';

/** OPS-COR-01A: cashier management is under Branch Management; the old Loyalty and Cashier-app addresses only forward. */
describe('cashier management relocation', () => {
  it('forwards the old Loyalty cashiers page to Branch Management, keeping the branch', async () => {
    await expect(LoyaltyCashiersMoved({ searchParams: Promise.resolve({ branch: 'b 1' }) })).rejects.toThrow('REDIRECT:/dashboard/branches/cashiers?branch=b%201');
    await expect(LoyaltyCashiersMoved({ searchParams: Promise.resolve({}) })).rejects.toThrow('REDIRECT:/dashboard/branches/cashiers');
  });

  it('forwards the legacy Cashier-app account, activity and invitation pages', async () => {
    await expect(LegacyAccounts({ searchParams: Promise.resolve({ branch: 'x' }) })).rejects.toThrow('REDIRECT:/dashboard/branches/cashiers?branch=x');
    await expect(LegacyActivity({ searchParams: Promise.resolve({ branchId: 'x', category: 'session' }) })).rejects.toThrow('REDIRECT:/dashboard/branches/cashiers/activity?branchId=x&category=session');
    await expect(LegacyActivity({ searchParams: Promise.resolve({}) })).rejects.toThrow('REDIRECT:/dashboard/branches/cashiers/activity');
    expect(() => LegacyInvitations()).toThrow('REDIRECT:/dashboard/branches/cashiers/invitations');
  });
});
