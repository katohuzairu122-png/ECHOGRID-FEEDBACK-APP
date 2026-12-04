import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Logo } from './logo';

/** The full logo as a link to the public landing page ("/"), so sign-in and sign-up screens always have a way home. */
export function HomeLogoLink({ iconSize = 40 }: { iconSize?: number }) {
  const t = useTranslations('common');
  return (
    <Link href="/" aria-label={t('homeLink')} className="inline-flex rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600">
      <Logo variant="full" iconSize={iconSize} />
    </Link>
  );
}
