import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ redirect: (to: string): never => { throw new Error(`REDIRECT:${to}`); } }));

import LegacyCustomerQrPage from './page';

describe('legacy /loyalty/dashboard/qr (CX-LOYALTY-UNIFIED-01)', () => {
  it('redirects to the unified My Loyalty page', async () => {
    await expect(LegacyCustomerQrPage({ searchParams: Promise.resolve({}) })).rejects.toThrow('REDIRECT:/loyalty/dashboard/loyalties');
  });

  it('keeps the query string of existing deep links (guidance, repeated values) and reads no customer data', async () => {
    await expect(LegacyCustomerQrPage({ searchParams: Promise.resolve({ guide: 'activation', x: ['1', '2'] }) }))
      .rejects.toThrow('REDIRECT:/loyalty/dashboard/loyalties?guide=activation&x=1&x=2');
  });
});
