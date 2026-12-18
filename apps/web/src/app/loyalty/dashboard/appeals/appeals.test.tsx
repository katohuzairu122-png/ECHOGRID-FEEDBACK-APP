import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import loyalty from '../../../../../messages/en/loyalty.json';

vi.mock('server-only', () => ({}));
const m = vi.hoisted(() => ({ rows: [] as unknown[], status: 200 }));
vi.mock('./appeal-form', () => ({ AppealForm: ({ sanctionId }: { sanctionId: string }) => <div data-testid="appeal-form">{sanctionId}</div> }));
vi.mock('@/lib/customer-api-client', () => ({ customerApiFetch: async () => { if (m.status !== 200) { const { ApiError } = await import('@/lib/api-client'); throw new ApiError('x', m.status, 'NOT_FOUND'); } return m.rows; } }));
vi.mock('next-intl/server', () => ({
  getFormatter: async () => ({ dateTime: () => 'date' }),
  getTranslations: async (ns: string) => (key: string) => {
    const v = [...ns.split('.'), ...key.split('.')].reduce<unknown>((n, p) => (n as Record<string, unknown> | undefined)?.[p], { loyalty });
    if (typeof v !== 'string') throw new Error(`missing ${ns}.${key}`);
    return v;
  },
}));
import CustomerAppealsPage from './page';

const row = { sanctionId: 's1', action: 'limit', reason: 'Too many requests', createdAt: '2026-01-01T00:00:00Z', appealId: null, appealStatus: null, appealReviewedAt: null, appealReviewReason: null };
beforeEach(() => { m.rows = []; m.status = 200; });
afterEach(cleanup);

describe('MASTER-02c customer appeals page', () => {
  it('says appeals are unavailable while the control is off', async () => {
    m.status = 404;
    render(await CustomerAppealsPage());
    expect(screen.getByTestId('appeals-disabled')).toBeTruthy();
  });
  it('shows the empty state', async () => {
    render(await CustomerAppealsPage());
    expect(screen.getByTestId('appeals-empty')).toBeTruthy();
  });
  it('offers the form only for a decision that has not been appealed, and shows a recorded decision note', async () => {
    m.rows = [row, { ...row, sanctionId: 's2', action: 'ban', appealId: 'a1', appealStatus: 'overturned', appealReviewedAt: '2026-01-02T00:00:00Z', appealReviewReason: 'Error found' }, { ...row, sanctionId: 's3', appealId: 'a2', appealStatus: 'submitted' }];
    render(await CustomerAppealsPage());
    expect(screen.getAllByTestId('appeal-form').map((e) => e.textContent)).toEqual(['s1']);
    const text = screen.getByTestId('appeals-list').textContent ?? '';
    expect(text).toContain('Decision overturned');
    expect(text).toContain('Error found');
    expect(text).toContain('waiting for a decision');
  });
});
