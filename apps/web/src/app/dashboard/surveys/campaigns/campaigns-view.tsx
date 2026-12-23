import { useTranslations } from 'next-intl';
import { Card, CardContent } from '@/components/ui';
import type { TcsaLoad, TcsaPublicationRow } from '@/lib/tcsa-types';
import { PublishForm } from './publish-form';

/** TCSA member campaigns: what the business has published and how many tickets were claimed and redeemed. Counts are real rows, never estimates. */
export function CampaignsView({ publications, canManage, currency, surveys, branches }: { branches: { id: string; name: string }[]; publications: TcsaLoad<TcsaPublicationRow[]>; canManage: boolean; currency: string; surveys: { id: string; name: string }[] }) {
  const t = useTranslations('dashboard.campaigns');
  if (publications.status === 'off') return <Card><CardContent role="status" data-state="off" className="py-5 text-sm text-neutral-700">{t('off')}</CardContent></Card>;
  if (publications.status !== 'ready') return <Card><CardContent role="status" data-state={publications.status} className="py-5 text-sm">{publications.status === 'forbidden' ? t('forbidden') : t('unavailable')}</CardContent></Card>;
  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm text-neutral-600">{t('intro')}</p>
      {canManage ? <PublishForm currency={currency} surveys={surveys} branches={branches} /> : null}
      {publications.data.length === 0 ? (
        <Card><CardContent data-testid="campaigns-empty" className="py-5 text-sm text-neutral-600">{t('empty')}</CardContent></Card>
      ) : (
        <ul className="flex flex-col gap-3">
          {publications.data.map((p) => (
            <li key={p.id}>
              <Card>
                <CardContent data-testid={`campaign-${p.id}`} className="flex flex-col gap-1 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-semibold text-neutral-900">{p.template ? t(`templates.${p.template}` as never) : t('noTemplate')}</h2>
                    <span className="text-xs text-neutral-600">{t(`status.${p.status}`)}</span>
                  </div>
                  <p className="text-sm text-neutral-700">{t('counts', { claimed: p.tickets, redeemed: p.redeemed })}</p>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
