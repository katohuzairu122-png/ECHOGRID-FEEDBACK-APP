import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { CustomerCapacityDto } from '@echo-grid-feedback/shared-types';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';
import { capacityTone, showCapacityUpgrade } from '@/lib/entitlement-presentation';

const TONE_BADGE = { neutral: 'neutral', info: 'accent', warning: 'warning', danger: 'danger' } as const;

/**
 * CAP-UX-01: enrolled-customer count, plan limit, remaining capacity, percentage used and an upgrade recommendation. Figures come from the server (the same
 * count the enrolment check uses). Existing customers are never removed and nothing is charged or upgraded automatically. When the plan has no enforced limit
 * only the count is shown; it is never described as unlimited.
 */
export function CustomerCapacityCard({ capacity, upgradeHref = '#plans' }: { capacity: CustomerCapacityDto; upgradeHref?: string }) {
  const t = useTranslations('dashboard.billing.capacity');
  const plans = useTranslations('dashboard.billing.plans.catalog');
  const limited = capacity.limit !== null && capacity.percentConsumed !== null;
  const tone = capacityTone(capacity.level);
  return (
    <Card data-capacity-level={capacity.level ?? 'none'}>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>{t('title')}</CardTitle>
          {capacity.level && capacity.level !== 'ok' && <Badge variant={TONE_BADGE[tone]}>{t(`level.${capacity.level}`)}</Badge>}
        </div>
        <CardDescription>{limited ? t('summary', { count: capacity.count, limit: capacity.limit ?? 0 }) : t('countOnly', { count: capacity.count })}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm text-neutral-700">
        {limited && (
          <>
            <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={capacity.percentConsumed ?? 0} aria-label={t('title')} className="h-2 w-full overflow-hidden rounded-full bg-neutral-100">
              <div className="h-full rounded-full bg-brand-600" style={{ width: `${capacity.percentConsumed}%` }} />
            </div>
            <p>{t('remaining', { remaining: capacity.remaining ?? 0, percent: capacity.percentConsumed ?? 0 })}</p>
            <p className="text-xs text-neutral-500">{t('existingProtected')}</p>
          </>
        )}
        {showCapacityUpgrade(capacity) && capacity.upgradeTo && (
          <p>
            {t('upgradeRecommendation', { plan: plans(`${capacity.upgradeTo}.name`) })}{' '}
            <Link href={upgradeHref} className="font-medium text-brand-700 underline">{t('upgrade')}</Link>
          </p>
        )}
      </CardContent>
    </Card>
  );
}
