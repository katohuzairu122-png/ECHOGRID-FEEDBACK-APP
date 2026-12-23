import { getTranslations } from 'next-intl/server';
import { isTcsaWebEnabled } from '@/lib/tcsa-web-flag';
import { SurveysSectionsNav } from './sections-nav';

/** One top-level Surveys destination with six internal sections (SURVEYS-FINAL-01). Permissions are enforced by the API on every read and write. */
export default async function SurveysLayout({ children }: { children: React.ReactNode }) {
  const t = await getTranslations('dashboard.surveys');
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold text-neutral-900">{t('title')}</h1>
        <p className="text-sm text-neutral-600">{t('description')}</p>
      </header>
      <SurveysSectionsNav campaigns={isTcsaWebEnabled()} />
      {children}
    </div>
  );
}
