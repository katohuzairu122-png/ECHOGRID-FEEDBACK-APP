'use client';

import { useEffect, useState } from 'react';
import QRCode from 'react-qr-code';
import { useTranslations } from 'next-intl';
import { CompactCopyLink } from '@/components/compact-copy-link';

/**
 * The customer link and a scannable QR for one OPEN campaign. The link is the existing customer survey page; the origin is the
 * page's own origin, as for branch QR codes. Customers still have to be signed in and eligible, so sharing the link grants nothing.
 */
export function SurveyShareCard({ campaignId, name }: { campaignId: string; name: string }) {
  const t = useTranslations('dashboard.surveys.distribution');
  const [origin, setOrigin] = useState('');
  useEffect(() => setOrigin(window.location.origin), []);
  const url = origin ? `${origin}/loyalty/dashboard/surveys/${campaignId}` : '';
  if (!url) return <p className="text-sm text-neutral-600" role="status">{t('preparing')}</p>;
  return (
    <div className="flex flex-col gap-3">
      <CompactCopyLink url={url} label={t('link')} copyLabel={t('copy')} copiedLabel={t('copied')} copyFailedLabel={t('copyFailed')} />
      <figure className="flex w-fit flex-col items-center gap-2 rounded-lg bg-white p-3" data-testid={`qr-${campaignId}`}>
        <QRCode value={url} size={144} level="M" title={t('qrTitle', { name })} />
        <figcaption className="text-xs text-neutral-700">{t('qrCaption')}</figcaption>
      </figure>
    </div>
  );
}
