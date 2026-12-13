'use server';

import { cookies } from 'next/headers';
import { apiFetch, ApiError } from '@/lib/api-client';
import { getActiveBusiness } from '@/lib/business';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { CASHIER_ADMIN_REAUTH_COOKIE } from '@/lib/cookies';
import type { CashierAccountDto, CashierBusinessCodeDto } from '@/lib/cashier-accounts-types';

/**
 * BRANCH-PRO-03: Access Details on the branch pages. These are thin forwarders to the EXISTING business-scoped `/cashier-accounts` routes, which
 * remain the only authority (`cashier:manage`, business-wide access, fresh administrator password proof for every change). Identifiers are fetched
 * only when the owner asks to see them, so they are never part of the initial page payload. No password is returned, stored or logged here.
 */
export interface BranchAccessData {
  cashierCode: string | null;
  cashiers: { id: string; displayName: string; username: string; status: CashierAccountDto['status']; locked: boolean }[];
}
export type BranchAccessResult =
  | { ok: true; data: BranchAccessData }
  | { ok: false; reason: 'forbidden' | 'failed' };
export type BranchAccessMutation = { status: 'ok' | 'reauthRequired' | 'failed'; error?: string };

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REAUTH_TTL_SECONDS = 300;

export async function loadBranchAccessAction(branchId: string): Promise<BranchAccessResult> {
  if (!ID.test(branchId)) return { ok: false, reason: 'failed' };
  try {
    const business = await getActiveBusiness();
    if (!business) return { ok: false, reason: 'failed' };
    const [accounts, code] = await Promise.all([
      apiFetch<CashierAccountDto[]>('/cashier-accounts', { businessId: business.id, cache: 'no-store' }),
      apiFetch<CashierBusinessCodeDto>('/cashier-accounts/business-code', { businessId: business.id, cache: 'no-store' }),
    ]);
    return {
      ok: true,
      data: {
        cashierCode: code.cashierCode,
        cashiers: accounts.filter((a) => a.branches.some((b) => b.id === branchId))
          .map((a) => ({ id: a.id, displayName: a.displayName, username: a.username, status: a.status, locked: a.locked })),
      },
    };
  } catch (err) {
    rethrowControlFlow(err);
    return { ok: false, reason: err instanceof ApiError && (err.status === 403 || err.status === 401) ? 'forbidden' : 'failed' };
  }
}

/** Password re-entry for the 5-minute proof, kept in an httpOnly cookie scoped to the branch pages. */
export async function branchAccessReauthAction(password: string): Promise<BranchAccessMutation> {
  try {
    const business = await getActiveBusiness();
    if (!business) return { status: 'failed' };
    const res = await apiFetch<{ proof: string }>('/cashier-accounts/reauth', { method: 'POST', businessId: business.id, body: JSON.stringify({ password }) });
    (await cookies()).set(CASHIER_ADMIN_REAUTH_COOKIE, res.proof, {
      httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', path: '/dashboard/branches', maxAge: REAUTH_TTL_SECONDS,
    });
    return { status: 'ok' };
  } catch (err) {
    rethrowControlFlow(err);
    return { status: 'failed', ...(err instanceof ApiError && err.code ? { error: err.code } : {}) };
  }
}

/** Replaces the password only (same account, same branch assignments, same history). Existing sessions of that cashier are signed out by the API. */
export async function branchSetCashierPasswordAction(accountId: string, password: string): Promise<BranchAccessMutation> {
  if (!ID.test(accountId)) return { status: 'failed' };
  try {
    const business = await getActiveBusiness();
    if (!business) return { status: 'failed' };
    const proof = (await cookies()).get(CASHIER_ADMIN_REAUTH_COOKIE)?.value;
    await apiFetch(`/cashier-accounts/${encodeURIComponent(accountId)}/reset-credential`, {
      method: 'POST', businessId: business.id, headers: proof ? { 'X-Reauth-Proof': proof } : {}, body: JSON.stringify({ password }),
    });
    return { status: 'ok' };
  } catch (err) {
    rethrowControlFlow(err);
    if (err instanceof ApiError && err.code === 'REAUTH_REQUIRED') return { status: 'reauthRequired' };
    return { status: 'failed', ...(err instanceof ApiError && err.code ? { error: err.code } : {}) };
  }
}
