import { useTranslations } from 'next-intl';

/**
 * The responsibility notice shown in the business Community experience. It states the principle only: users are responsible for what they publish
 * and Tentaship keeps appropriate rights, subject to applicable law. It does not claim the platform has no responsibility, and it is not a legal
 * document (the Community Standards and Terms are separate and unchanged).
 */
export function ResponsibilityNotice() {
  const t = useTranslations('businessCommunity.moderation.responsibility');
  return (
    <section aria-labelledby="community-responsibility" className="mt-4 rounded-md border border-neutral-200 p-3 text-sm" data-testid="responsibility-notice">
      <h2 id="community-responsibility" className="font-medium">{t('title')}</h2>
      <p className="mt-1">{t('users')}</p>
      <p className="mt-1">{t('rights')}</p>
    </section>
  );
}
