import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Card, CardContent } from '@/components/ui';
import { SURVEY_TEMPLATES } from '@/lib/survey-templates';

/** Starter templates: choosing one pre-fills the builder, and every question stays editable before anything is saved. */
export function SurveyTemplatesView({ canManage }: { canManage: boolean }) {
  const t = useTranslations('dashboard.surveys.templates');
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-neutral-600">{t('description')}</p>
      <ul className="grid gap-4 md:grid-cols-2">
        {SURVEY_TEMPLATES.map((template) => (
          <li key={template.id}>
            <Card>
              <CardContent className="flex flex-col gap-3 py-5" data-testid={`template-${template.id}`}>
                <h2 className="text-base font-semibold text-neutral-900">{t(`${template.id}.name` as never)}</h2>
                <p className="text-sm text-neutral-600">{t(`${template.id}.description` as never)}</p>
                <p className="text-xs text-neutral-600">{t('questionsCount', { count: template.questions.length })}</p>
                {canManage ? (
                  <Link href={`/dashboard/surveys/new?template=${template.id}`} className="inline-flex min-h-11 w-fit items-center rounded-md bg-brand-700 px-4 text-sm font-semibold text-white" aria-label={`${t('use')}: ${t(`${template.id}.name` as never)}`}>
                    {t('use')}
                  </Link>
                ) : null}
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}
