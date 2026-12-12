import { useFormatter, useTranslations } from 'next-intl';
import type { RedemptionAvailability } from '@echo-grid-feedback/shared-types';

export function RedemptionScheduleNotice({ availability, expiry }: {
  availability: RedemptionAvailability;
  expiry?: string | null | undefined;
}) {
  const t = useTranslations('loyalty.redemptionSchedule');
  const format = useFormatter();
  if (availability.mode === 'anytime') return null;
  const { window, open, timeZone } = availability;
  const withZone = (value: string) => format.dateTime(new Date(value), { dateStyle: 'medium', timeStyle: 'short', timeZone });
  return (
    <div className="space-y-1 text-sm" data-testid="redemption-schedule-notice">
      <p className="font-medium">{open ? t('open') : t('closed')}</p>
      {window ? <p>{t('window', { from: withZone(window.opensAt), until: withZone(window.closesAt), zone: timeZone })}</p> : <p>{t('noWindow')}</p>}
      {!open && expiry && (!window || Date.parse(expiry) <= Date.parse(window.opensAt)) ? <p role="note">{t('expiryConflict')}</p> : null}
      <p>{t('earningContinues')}</p>
    </div>
  );
}
