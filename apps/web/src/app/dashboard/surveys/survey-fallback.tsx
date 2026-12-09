import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Card, CardContent } from '@/components/ui';

/** A load that failed is never an empty list or a zero: the section says so, and offers a retry for an outage. */
export function SurveyFallback({ status, href }: { status: 'forbidden' | 'unavailable'; href: string }) {
  const t = useTranslations('dashboard.surveys');
  return (
    <Card>
      <CardContent role="status" data-state={status} className="flex flex-col gap-2 py-5">
        <p>{status === 'forbidden' ? t('forbidden') : t('unavailable')}</p>
        {status === 'unavailable' && (
          <Link href={href} className="inline-flex min-h-11 items-center text-sm font-medium text-brand-700 underline">
            {t('retry')}
          </Link>
        )}
      </CardContent>
    </Card>
  );
}

/** Whole-number or one-decimal percentage, or an em dash when there is nothing measurable. Never an invented figure. */
export function percentOrDash(value: number | null): string {
  return value === null ? '—' : `${value}%`;
}
