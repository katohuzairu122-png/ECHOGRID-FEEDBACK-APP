// @vitest-environment node

// This Route Handler uses the server runtime's native Request and FormData pair.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api-error';

const apiFetch = vi.fn();
const getActiveBusiness = vi.fn();
const redirect = vi.fn((to: string) => { throw new Error(`NEXT_REDIRECT:${to}`); });
vi.mock('server-only', () => ({}));
vi.mock('@/lib/api-client', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));
vi.mock('@/lib/business', () => ({ getActiveBusiness: () => getActiveBusiness() }));
vi.mock('next/navigation', () => ({ redirect: (to: string) => redirect(to) }));

import { POST } from './route';

const ID = '11111111-1111-4111-8111-111111111111';
const post = (fields: Record<string, string>, origin: string | null = 'https://app.test') => {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.set(k, v);
  return POST(new Request('https://app.test/dashboard/surveys/responses/export', { method: 'POST', body, headers: origin ? { origin } : {} }));
};

beforeEach(() => {
  apiFetch.mockReset();
  getActiveBusiness.mockReset();
  redirect.mockClear();
  getActiveBusiness.mockResolvedValue({ id: 'biz-1' });
});

describe('SURVEYS-EXPORT-01 export download route', () => {
  it('refuses a request that does not come from this site, before calling the API', async () => {
    expect((await post({ campaign: ID }, 'https://evil.test')).status).toBe(403);
    expect((await post({ campaign: ID }, null)).status).toBe(403);
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it('never sends a non-UUID campaign to the API', async () => {
    const res = await post({ campaign: '../../admin' });
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toContain('export=failed');
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it('returns the CSV as a private attachment with a UTF-8 byte order mark and no customer identity in the name', async () => {
    apiFetch.mockResolvedValue({ csv: '"reference"\r\n"abcd1234"\r\n', rowCount: 1, columns: 1, truncated: false, maxRows: 5000 });
    const res = await post({ campaign: ID });
    expect(apiFetch).toHaveBeenCalledWith(`/surveys/campaigns/${ID}/responses/export`, expect.objectContaining({ method: 'POST', businessId: 'biz-1' }));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(res.headers.get('content-disposition')).toMatch(/^attachment; filename="survey-responses-11111111-\d{4}-\d{2}-\d{2}\.csv"$/);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    // text() would strip the mark, so read the raw bytes: EF BB BF then the CSV.
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)).toBe('\uFEFF"reference"\r\n"abcd1234"\r\n');
  });

  it('marks a truncated export in the file name and a header', async () => {
    apiFetch.mockResolvedValue({ csv: 'x', rowCount: 5000, columns: 1, truncated: true, maxRows: 5000 });
    const res = await post({ campaign: ID });
    expect(res.headers.get('content-disposition')).toContain('-newest-5000.csv');
    expect(res.headers.get('x-export-truncated')).toBe('true');
  });

  it('sends the person back with a forbidden or failed status instead of an empty file', async () => {
    apiFetch.mockRejectedValueOnce(new ApiError('no', 403, 'FORBIDDEN'));
    const denied = await post({ campaign: ID });
    expect(denied.status).toBe(303);
    expect(denied.headers.get('location')).toContain('export=forbidden');
    apiFetch.mockRejectedValueOnce(new ApiError('boom', 500, 'INTERNAL'));
    const failed = await post({ campaign: ID });
    expect(failed.headers.get('location')).toContain('export=failed');
    expect(failed.headers.get('location')).toContain(`campaign=${ID}`);
  });

  it('sends an expired session to sign-in', async () => {
    apiFetch.mockRejectedValueOnce(new ApiError('no', 401, 'UNAUTHORIZED'));
    await expect(post({ campaign: ID })).rejects.toThrow('NEXT_REDIRECT:/login');
  });
});
