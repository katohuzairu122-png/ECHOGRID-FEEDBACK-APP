import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api-error';
import { apiFetch } from '@/lib/api-client';
import { getActiveBusiness } from '@/lib/business';
import { confirmSecondFactorAction, executeTransitionAction, previewTransitionAction } from './loyalty-transition';

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/api-client', () => ({ apiFetch: vi.fn() }));
vi.mock('@/lib/business', () => ({ getActiveBusiness: vi.fn() }));
const P = '11111111-1111-4111-8111-111111111111';
const D = 'b'.repeat(64);
beforeEach(() => { vi.clearAllMocks(); vi.mocked(getActiveBusiness).mockResolvedValue({ id: 'biz' } as Awaited<ReturnType<typeof getActiveBusiness>>); });

it('validates ids, digest, code and key locally before calling the API', async () => {
  expect(await previewTransitionAction('not-a-uuid')).toEqual({ ok: false, code: 'INVALID' });
  expect(await confirmSecondFactorAction({ programmeId: P, impactDigest: 'x', password: 'p', code: '123456' })).toEqual({ ok: false, code: 'INVALID' });
  expect(await confirmSecondFactorAction({ programmeId: P, impactDigest: D, password: 'p', code: '12345' })).toEqual({ ok: false, code: 'INVALID' });
  expect(await executeTransitionAction({ programmeId: P, impactDigest: D, idempotencyKey: 'short', proof: P, ownerAcknowledged: true })).toEqual({ ok: false, code: 'INVALID' });
  expect(apiFetch).not.toHaveBeenCalled();
});

it('sends the proof only as the X-Mfa-Proof header and never in the body; failures become stable codes, never server text', async () => {
  vi.mocked(apiFetch).mockResolvedValueOnce({ replayed: false });
  expect(await executeTransitionAction({ programmeId: P, impactDigest: D, idempotencyKey: 'ui-abcdefgh', proof: P, ownerAcknowledged: true })).toEqual({ ok: true, replayed: false });
  const init = vi.mocked(apiFetch).mock.calls[0]![1]!;
  expect((init.headers as Record<string, string>)['X-Mfa-Proof']).toBe(P);
  expect(String(init.body)).not.toContain(P);
  for (const [apiCode, code] of [['MFA_CODE_INVALID', 'WRONG_CODE'], ['INVALID_CREDENTIALS', 'WRONG_PASSWORD'], ['MFA_LOCKED', 'LOCKED'], ['TRANSITION_IMPACT_CHANGED', 'IMPACT_CHANGED'], ['MFA_PROOF_INVALID', 'PROOF_INVALID'], ['NOT_FOUND', 'UNAVAILABLE'], ['TRANSITION_LIABILITY_MISMATCH', 'MISMATCH']] as const) {
    vi.mocked(apiFetch).mockRejectedValueOnce(new ApiError('server text', 400, apiCode));
    expect(await executeTransitionAction({ programmeId: P, impactDigest: D, idempotencyKey: 'ui-abcdefgh', proof: P, ownerAcknowledged: true })).toEqual({ ok: false, code });
  }
  vi.mocked(apiFetch).mockRejectedValueOnce(new Error('network'));
  expect(await executeTransitionAction({ programmeId: P, impactDigest: D, idempotencyKey: 'ui-abcdefgh', proof: P, ownerAcknowledged: true })).toEqual({ ok: false, code: 'FAILED' });
});
