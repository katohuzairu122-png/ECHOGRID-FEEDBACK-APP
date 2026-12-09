import { useTranslations } from 'next-intl';
import type { SurveyCampaignSummaryDto } from '@/lib/business-surveys-types';

/** A plain GET form so a campaign choice is a real URL (back button, bookmark) and works without client JavaScript. */
export function CampaignPicker({ campaigns, selected }: { campaigns: SurveyCampaignSummaryDto[]; selected: string | null }) {
  const t = useTranslations('dashboard.surveys');
  return (
    <form method="get" className="flex flex-wrap items-end gap-3">
      <label className="flex flex-col gap-1 text-sm">
        <span>{t('pickCampaign')}</span>
        <select name="campaign" defaultValue={selected ?? ''} className="min-h-11 max-w-full rounded-md border border-neutral-300 px-3">
          {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </label>
      <button type="submit" className="min-h-11 rounded-md border border-neutral-300 px-4 text-sm font-medium">{t('mine.apply')}</button>
    </form>
  );
}
