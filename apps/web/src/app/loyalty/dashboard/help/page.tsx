import { getTranslations } from 'next-intl/server';
import { HelpTutorials } from '@/components/guidance/help-tutorials';

export const dynamic = 'force-dynamic';

/** UGS-01G: Help & Tutorials for customers, reached from the Menu. */
export default async function CustomerHelpPage() {
  const t = await getTranslations('guidance.help');
  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-2xl font-semibold text-neutral-900">{t('title')}</h1>
        <p className="text-sm text-neutral-600">{t('subtitle')}</p>
      </header>
      <HelpTutorials continueHref="/loyalty/join" />
    </div>
  );
}
