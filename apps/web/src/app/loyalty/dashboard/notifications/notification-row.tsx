import { Badge, Card, CardContent } from '@/components/ui';
import type { RewardNotificationItem } from '@/lib/reward-notifications';

/** One inbox row. Presentational: all text arrives already localized and the open action is injected (so it renders without server imports). */
export function NotificationRow({
  item,
  action,
  title,
  points,
  unreadLabel,
  when,
}: {
  item: RewardNotificationItem;
  action: (form: FormData) => void | Promise<void>;
  title: string;
  points: string | null;
  unreadLabel: string;
  when: string;
}) {
  return (
    <li className="min-w-0">
      <form action={action}>
        <input type="hidden" name="id" value={item.id} />
        <input type="hidden" name="businessId" value={item.businessId} />
        <button type="submit" className="block w-full rounded-xl text-start" data-testid="reward-notification" data-read={item.read ? 'true' : 'false'}>
          <Card className="transition-colors hover:border-brand-300">
            <CardContent className="flex items-start gap-3 py-4">
              <span className={`mt-1 size-2.5 shrink-0 rounded-full ${item.read ? 'bg-transparent' : 'bg-brand-600'}`} aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <p className="min-w-0 break-words font-semibold text-neutral-900">{title}</p>
                  {!item.read && <Badge variant="accent" className="shrink-0">{unreadLabel}</Badge>}
                </div>
                <p className="mt-1 break-words text-sm text-neutral-700">
                  <bdi>{item.businessName}</bdi>
                  {item.rewardName ? <> · <bdi>{item.rewardName}</bdi></> : null}
                  {points ? <> · {points}</> : null}
                </p>
                <time dateTime={item.occurredAt} className="text-xs text-neutral-600">{when}</time>
              </div>
            </CardContent>
          </Card>
        </button>
      </form>
    </li>
  );
}
