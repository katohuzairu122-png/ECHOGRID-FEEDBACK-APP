'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';

/**
 * App-wide 404. Next's built-in page is a dead end with no navigation, and
 * gated features answer a deliberate generic 404 (a disabled control must not
 * reveal that the feature exists), so the screen needs a way out. It adds only
 * a Back action and reuses existing copy; the 404 wording itself is unchanged.
 */
export default function NotFound() {
  const router = useRouter();
  const t = useTranslations('common.workspace');
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-6 p-6 text-center">
      <p className="text-sm" role="status">
        <span className="font-semibold">404</span>
        <span aria-hidden="true"> | </span>
        This page could not be found.
      </p>
      <Button type="button" onClick={() => router.back()} data-testid="not-found-back">{t('back')}</Button>
    </div>
  );
}
