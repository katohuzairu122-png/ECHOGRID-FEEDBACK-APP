import { useTranslations } from 'next-intl';
import type { QrHomeCounts } from './qr-home-counts';

/** GCLAP-01: Memberships, Rewards and Coupons. A figure that cannot be read is shown as unavailable, never as zero. */
export function QrHomeCounters({ counts }: { counts: QrHomeCounts | null }) {
  const t = useTranslations('loyalty.customer.qrPage');
  const cells = [
    { key: 'memberships', label: t('memberships'), value: counts?.memberships },
    { key: 'rewards', label: t('rewards'), value: counts?.rewards },
    { key: 'coupons', label: t('coupons'), value: counts?.coupons },
  ] as const;
  return (
    <ul aria-label={t('countsLabel')} className="grid grid-cols-3 gap-2" data-testid="qr-home-counters">
      {cells.map((cell) => (
        <li key={cell.key} data-testid={`qr-count-${cell.key}`} className="min-w-0 rounded-lg border border-current/20 p-3 text-center">
          <p className="text-2xl font-semibold" aria-label={cell.value === undefined ? `${cell.label}: ${t('countUnavailable')}` : undefined}>
            {cell.value === undefined ? '—' : `${cell.value}${counts?.partial ? '+' : ''}`}
          </p>
          <p className="break-words text-xs">{cell.label}</p>
        </li>
      ))}
    </ul>
  );
}
