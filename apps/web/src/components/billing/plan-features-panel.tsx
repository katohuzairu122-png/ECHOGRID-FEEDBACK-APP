import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { EntitlementViewDto } from '@echo-grid-feedback/shared-types';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';
import { canOfferUpgrade, isFeatureFaint, sortFeatures } from '@/lib/entitlement-presentation';

/**
 * ENT-UX-01: paid capabilities stay discoverable. A locked capability shows its name, a lock indicator, the minimum approved plan, the benefit and an upgrade
 * action. Presentation only: the server enforces every capability, and no restricted data is rendered. Only a subscription lock offers an upgrade; an unavailable
 * capability, an inactive control or a missing provider is described as such and never offered for purchase.
 */
export function PlanFeaturesPanel({ view, upgradeHref = '#plans' }: { view: EntitlementViewDto; upgradeHref?: string }) {
  const t = useTranslations('dashboard.billing.entitlements');
  const plans = useTranslations('dashboard.billing.plans.catalog');
  const planName = (key: string) => (['free', 'starter', 'growth', 'business', 'enterprise'].includes(key) ? plans(`${key}.name`) : key);
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <CardDescription>
          {view.planKey ? t('currentPlan', { plan: planName(view.planKey) }) : t('noPlan')} · {t(`subscription.${view.subscription}`)}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2" aria-label={t('title')}>
          {sortFeatures(view.features).map((f) => {
            const faint = isFeatureFaint(f.state);
            const known = t.has(`features.${f.feature}.name`);
            if (!known) return null;
            return (
              <li key={f.feature} data-feature={f.feature} data-state={f.state} className={`flex flex-col gap-1 rounded-md border border-neutral-200 p-3 ${faint ? 'opacity-60' : ''}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-neutral-900">
                    {f.state === 'locked_subscription' && <span aria-hidden="true">🔒 </span>}
                    {t(`features.${f.feature}.name`)}
                  </span>
                  <Badge variant={f.state === 'available' ? 'success' : 'neutral'}>{t(`state.${f.state}`)}</Badge>
                </div>
                <p className="text-xs text-neutral-500">{t(`features.${f.feature}.benefit`)}</p>
                {canOfferUpgrade(f) && f.minimumPlan && (
                  <p className="text-xs text-neutral-700">
                    {t('requiresPlan', { plan: planName(f.minimumPlan) })}{' '}
                    <Link href={upgradeHref} className="font-medium text-brand-700 underline">{t('upgrade')}</Link>
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
