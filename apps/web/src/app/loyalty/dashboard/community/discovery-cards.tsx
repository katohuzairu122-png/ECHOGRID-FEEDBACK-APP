import Link from 'next/link';
import { useTranslations } from 'next-intl';

/**
 * GCLAP-01 (roadmap page 05, F Discovery): Tentaship Shuffle, Tentaship Drops and Tentaship Badges as short cards. Only Shuffle discovery has a customer destination today;
 * Drops and Badges are shown as "not available yet" (their controls stay off by default, and transactional Drops stays inactive until the reservation safeguards pass).
 * Nothing here awards, reserves or promises anything.
 */
const CARDS = [
  { key: 'shuffle', href: '/loyalty/dashboard/discover', body: 'shuffleBody' },
  { key: 'drops', href: null, body: 'dropsBody' },
  { key: 'badges', href: null, body: 'badgesBody' },
] as const;

export function DiscoveryCards() {
  const names = useTranslations('loyalty.customer.notificationCategories.labels');
  const t = useTranslations('loyalty.customer.discovery');
  return (
    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-3" data-testid="discovery-cards">
      {CARDS.map((card) => (
        <li key={card.key} className="flex flex-col gap-1 rounded-lg border border-current/20 p-4" data-testid={`discovery-card-${card.key}`}>
          <h2 className="text-base font-semibold">{names(card.key)}</h2>
          <p className="text-sm">{t(card.body)}</p>
          {card.href ? (
            <Link href={card.href} className="mt-1 inline-flex min-h-11 items-center font-medium underline" data-testid={`discovery-open-${card.key}`}>{t('open')}</Link>
          ) : (
            <p className="mt-1 inline-flex min-h-11 items-center text-sm opacity-80" data-testid={`discovery-unavailable-${card.key}`}>{t('unavailable')}</p>
          )}
        </li>
      ))}
    </ul>
  );
}
