import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiFetch = vi.fn();
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/api-client', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));
vi.mock('@/lib/business', () => ({ getActiveBusiness: async () => ({ id: 'biz-1' }) }));

import { ApiError } from '@/lib/api-error';
import { kioskTerminalAction } from './kiosk-terminals';

const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };

describe('kioskTerminalAction', () => {
  beforeEach(() => apiFetch.mockReset());

  it('returns the one-time credential only from the registration response', async () => {
    apiFetch.mockResolvedValueOnce({ credential: 'kt_x.y' });
    const r = await kioskTerminalAction({}, form({ intent: 'register', label: ' Front ', branchId: 'b1' }));
    expect(r).toEqual({ registered: true, credential: 'kt_x.y' });
    expect(JSON.parse(apiFetch.mock.calls[0]![1].body)).toEqual({ label: 'Front', branchId: 'b1' });
  });
  it('rejects an empty name or missing branch before calling the API', async () => {
    expect((await kioskTerminalAction({}, form({ intent: 'register', label: ' ', branchId: 'b1' }))).errorCode).toBe('INVALID');
    expect((await kioskTerminalAction({}, form({ intent: 'register', label: 'x', branchId: '' }))).errorCode).toBe('INVALID');
    expect(apiFetch).not.toHaveBeenCalled();
  });
  it('revoking needs explicit confirmation and never calls the API without it', async () => {
    expect((await kioskTerminalAction({}, form({ intent: 'revoke', terminalId: 't1' }))).errorCode).toBe('CONFIRM_REQUIRED');
    expect((await kioskTerminalAction({}, form({ intent: 'revokeAll' }))).errorCode).toBe('CONFIRM_REQUIRED');
    expect(apiFetch).not.toHaveBeenCalled();
  });
  it('revokes one terminal and all terminals with confirm', async () => {
    apiFetch.mockResolvedValueOnce({}).mockResolvedValueOnce({ revoked: 3 });
    expect(await kioskTerminalAction({}, form({ intent: 'revoke', terminalId: 't/1', confirm: 'yes' }))).toEqual({ revoked: 1 });
    expect(apiFetch.mock.calls[0]![0]).toBe('/kiosk-terminals/t%2F1/revoke');
    expect(await kioskTerminalAction({}, form({ intent: 'revokeAll', confirm: 'yes' }))).toEqual({ revoked: 3 });
  });
  it('maps API errors to stable codes without leaking server text', async () => {
    apiFetch.mockRejectedValueOnce(new ApiError('Not found.', 404, 'NOT_FOUND'));
    expect((await kioskTerminalAction({}, form({ intent: 'register', label: 'x', branchId: 'b' }))).errorCode).toBe('UNAVAILABLE');
    apiFetch.mockRejectedValueOnce(new ApiError('secret detail', 403, 'FORBIDDEN'));
    const r = await kioskTerminalAction({}, form({ intent: 'register', label: 'x', branchId: 'b' }));
    expect(r).toEqual({ errorCode: 'NOT_ALLOWED' });
  });
});
