import 'server-only';
import { customerApiFetch } from './customer-api-client';

/** REWARD-NOTIFY-01 read side: the signed-in customer's own loyalty inbox. The API scopes every row to the session customer. */
export const REWARD_NOTIFICATION_KINDS = ['points_received', 'stamp_received', 'reward_received', 'reward_redeemed'] as const;
export type RewardNotificationKind = (typeof REWARD_NOTIFICATION_KINDS)[number];
export type RewardNotificationItem = {
  id: string; kind: RewardNotificationKind; businessId: string; businessName: string;
  rewardName: string | null; points: number | null; occurredAt: string; read: boolean;
};
export type RewardNotificationPage = { items: RewardNotificationItem[]; nextCursor: string | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const CURSOR = /^[A-Za-z0-9_-]{1,300}$/;
const str = (v: unknown, max: number): string => (typeof v === 'string' && v.length <= max ? v : '');

export function parseRewardNotifications(raw: unknown): RewardNotificationPage {
  const r = raw as { items?: unknown[]; nextCursor?: unknown } | null;
  if (!r || !Array.isArray(r.items) || r.items.length > 50) throw new Error('Invalid notifications');
  return {
    items: r.items.map((x) => {
      const n = x as Record<string, unknown>;
      if (typeof n.id !== 'string' || !UUID.test(n.id) || typeof n.businessId !== 'string' || !UUID.test(n.businessId)
        || !(REWARD_NOTIFICATION_KINDS as readonly unknown[]).includes(n.kind)) throw new Error('Invalid notification');
      return {
        id: n.id, kind: n.kind as RewardNotificationKind, businessId: n.businessId, businessName: str(n.businessName, 120),
        rewardName: typeof n.rewardName === 'string' ? str(n.rewardName, 120) : null,
        points: typeof n.points === 'number' && Number.isFinite(n.points) ? n.points : null,
        occurredAt: str(n.occurredAt, 40), read: n.read === true,
      };
    }),
    nextCursor: typeof r.nextCursor === 'string' && CURSOR.test(r.nextCursor) ? r.nextCursor : null,
  };
}

export async function getRewardNotifications(cursor?: string): Promise<RewardNotificationPage> {
  const query = cursor && CURSOR.test(cursor) ? `&cursor=${cursor}` : '';
  return parseRewardNotifications(await customerApiFetch<unknown>(`/loyalty/me/notifications?limit=20${query}`, { cache: 'no-store' }, '/loyalty/dashboard/notifications'));
}
