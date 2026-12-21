'use server';

import type { JoinDisclosureDto, LoyaltyAccountDto, LoyaltyRewardDto, QrResolveDto, ResolveBusinessQrActionsResultDto } from '@echo-grid-feedback/shared-types';
import { businessQrTarget } from '@/lib/business-qr-target';
import { customerApiFetch } from '@/lib/customer-api-client';
import { publicApiFetch } from '@/lib/public-api-client';
import { loadJoinDisclosure } from '@/lib/legal/join-disclosure';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { loadCardQrAction, type CustomerQrCredential } from './loyalty-customer';

export type GuidedQrResult =
  | { status: 'join'; token: string; businessName: string; branchName: string; disclosure: Extract<JoinDisclosureDto, { active: true }> | null }
  | { status: 'member'; token: string; businessName: string; branchName: string; points: number; rewards: { name: string; pointsCost: number | null }[]; card: CustomerQrCredential }
  | { status: 'unavailable' };

/** Same authenticated resolution and disclosure contracts as the enrollment landing.
 * Never accept a business ID that a caller supplied, mint membership, or infer success
 * from local preferences. Every card requires a fresh active membership resolution. */
export async function resolveGuidedQrAction(scanned: string): Promise<GuidedQrResult> {
  if (typeof scanned !== 'string') return { status: 'unavailable' };
  const target = businessQrTarget(scanned);
  if (!target) return { status: 'unavailable' };
  const token = decodeURIComponent(target.slice('/loyalty/'.length));
  try {
    const qr = await publicApiFetch<QrResolveDto>('/qr/' + encodeURIComponent(token));
    const resolved = await customerApiFetch<ResolveBusinessQrActionsResultDto>('/loyalty/me/actions/resolve-business', {
      method: 'POST', body: JSON.stringify({ businessQrToken: token }), cache: 'no-store',
    }, target);
    if (resolved.membershipStatus === 'active' && resolved.actions.includes('OPEN_LOYALTY_CARD')) {
      const id = encodeURIComponent(resolved.businessId);
      const [summary, rewards, card] = await Promise.all([
        customerApiFetch<{ account: LoyaltyAccountDto }>('/loyalty/me/accounts/' + id, { cache: 'no-store' }, target),
        customerApiFetch<LoyaltyRewardDto[]>('/loyalty/me/rewards/' + id, { cache: 'no-store' }, target),
        loadCardQrAction(),
      ]);
      if (card.status !== 'ok') return { status: 'unavailable' };
      return { status: 'member', token, businessName: qr.businessName, branchName: qr.branchName, points: summary.account.points,
        rewards: rewards.map((reward) => ({ name: reward.name, pointsCost: reward.pointsCost })), card: { token: card.token, expiresAt: card.expiresAt } };
    }
    if (!resolved.actions.includes('JOIN_LOYALTY')) return { status: 'unavailable' };
    const disclosure = await loadJoinDisclosure({ qrToken: token }, target);
    return { status: 'join', token, businessName: qr.businessName, branchName: qr.branchName, disclosure };
  } catch (error) {
    rethrowControlFlow(error);
    return { status: 'unavailable' };
  }
}

/**
 * UGS-01C: participating business names for the guide's search, from the same public directory the join hub uses. Names only: a search
 * identifies a business, it never creates a membership (that still needs the business's own QR code and explicit consent).
 */
export async function listParticipatingBusinessesAction(): Promise<{ status: 'ok'; names: string[] } | { status: 'unavailable' }> {
  try {
    const data = await publicApiFetch<{ businesses: { name: string }[] }>('/public/businesses');
    return { status: 'ok', names: [...new Set(data.businesses.map((business) => business.name))].slice(0, 500) };
  } catch (error) {
    rethrowControlFlow(error);
    return { status: 'unavailable' };
  }
}
