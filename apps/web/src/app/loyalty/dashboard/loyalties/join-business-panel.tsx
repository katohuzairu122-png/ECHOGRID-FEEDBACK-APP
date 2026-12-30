import { useTranslations } from 'next-intl';
import { ScanBusinessCard } from '../scan-business-card';

/**
 * CX-LOYALTY-UNIFIED-01: one clear "Join a business" action. The scanner, QR image selection, hardware-scanner field and business links are the existing
 * ScanBusinessCard, unchanged; a scan only opens the business page and joining stays the customer's explicit choice. Open by default only while the
 * customer has no membership yet.
 */
export function JoinBusinessPanel({ openByDefault }: { openByDefault: boolean }) {
  const t = useTranslations('loyalty.customer.scanBusiness');
  return (
    <details open={openByDefault} className="group" data-testid="join-business">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-center gap-2 rounded-full border border-current/30 px-4 font-medium [&::-webkit-details-marker]:hidden">
        <span aria-hidden="true" className="text-lg leading-none group-open:hidden">+</span>
        {t('title')}
      </summary>
      <div className="mt-3"><ScanBusinessCard compact /></div>
    </details>
  );
}
