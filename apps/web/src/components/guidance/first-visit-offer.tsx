'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui';
import { useGuidance } from './guidance-provider';

/**
 * A one-time, non-modal suggestion for the current page's tutorial. It is recorded as offered as soon as it appears, so ignoring it, closing it
 * or navigating away never brings it back; the tutorial stays available from Help & Tutorials.
 */
export function FirstVisitOffer({ tutorialId, onClose }: { tutorialId: string; onClose: () => void }) {
  const t = useTranslations('loyalty.guidance');
  const guidance = useGuidance();
  if (!guidance) return null;
  return (
    <div
      role="region"
      aria-label={t('launcher.label')}
      data-testid="guidance-offer"
      className="fixed inset-x-3 bottom-[calc(12rem+env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-md flex-wrap items-center gap-2 rounded-lg border border-neutral-200 bg-white p-3 text-sm text-neutral-900 shadow-lg lg:bottom-6"
    >
      <p className="min-w-0 flex-1 basis-48">{t('offer.body')}</p>
      <div className="flex gap-2">
        <Button type="button" size="sm" onClick={() => { onClose(); guidance.start(tutorialId); }}>{t('offer.start')}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>{t('offer.later')}</Button>
      </div>
    </div>
  );
}
