import { useFormatter, useTranslations } from 'next-intl';
import { USAGE_CAPABILITIES, type TcsaLoad, type TcsaUsage } from '@/lib/tcsa-types';

/**
 * TCSA-09B: the business's monthly allowances, consumption and remaining units for its CURRENT package, exactly as the API enforces them. A figure that cannot be
 * read is shown as unavailable, never as zero. Nothing here names a price; an Enterprise package states that allowances are contractual (never "unlimited").
 */
export function UsagePanel({ usage }: { usage: TcsaLoad<TcsaUsage> }) {
  const t = useTranslations('dashboard.campaigns.usage');
  const format = useFormatter();
  if (usage.status === 'off') return null;
  if (usage.status !== 'ready') return <p role="status" data-testid="usage-unavailable" className="text-sm">{t('unavailable')}</p>;
  const u = usage.data;
  const rows = USAGE_CAPABILITIES.map((c) => u.capabilities.find((x) => x.capability === c)).filter((x): x is NonNullable<typeof x> => Boolean(x));
  return (
    <section aria-labelledby="usage-h" data-testid="usage-panel" className="flex flex-col gap-2 rounded-md border border-neutral-200 p-4">
      <h2 id="usage-h" className="text-lg font-semibold">{t('title')}</h2>
      <p className="text-xs text-neutral-600">{t('resets', { date: format.dateTime(new Date(u.resetsAt), { dateStyle: 'medium' }) })}</p>
      <div className="overflow-x-auto">
        <table className="w-full text-start text-sm">
          <thead><tr><th scope="col" className="py-1 pe-3 text-start">{t('title')}</th><th scope="col" className="pe-3 text-start">{t('allowance')}</th><th scope="col" className="pe-3 text-start">{t('used')}</th><th scope="col" className="text-start">{t('left')}</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.capability} data-testid={`usage-${r.capability}`}>
                <th scope="row" className="py-1 pe-3 text-start font-normal">{t(`cap.${r.capability}`)}</th>
                {r.allowance === null || !r.available && r.remaining === null ? <td colSpan={3}>{t('notIncluded')}</td> : (
                  <><td className="pe-3">{r.allowance}</td><td className="pe-3">{r.consumed}</td><td>{r.remaining}</td></>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {u.enterpriseContractual ? <p className="text-xs">{t('contractual')}</p> : null}
      {u.upgradeEligible ? <p className="text-xs">{t('upgrade')}</p> : null}
      {u.usageExpansionEligible ? <p className="text-xs">{t('expansion')}</p> : null}
    </section>
  );
}
