'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Button, Card, CardContent, CardHeader, CardTitle, Switch } from '@/components/ui';
import { TUTORIALS, tutorialRevision } from '@/lib/guidance/registry';
import { RESUME_QUERY } from '@/lib/guidance/routes';
import { tutorialStatus } from '@/lib/guidance/store';
import { useGuidance } from './guidance-provider';

const FAQ = ['data', 'restart', 'later', 'devices'] as const;

/**
 * UGS-01G: Help & Tutorials. Lists only tutorials eligible for the current account; restarting one never touches activation, and the
 * suggestion preference only stops automatic offers (every tutorial stays available here).
 */
export function HelpCenter({ supportHref, reportHref }: { supportHref: string; reportHref: string | null }) {
  const guidance = useGuidance();
  const t = useTranslations('loyalty.guidance');
  const copy = useTranslations('loyalty.guidance.tutorials');
  if (!guidance) return null;
  const { state, eligible, gettingStarted, hydrated } = guidance;
  const tutorials = TUTORIALS.filter((tutorial) => eligible.includes(tutorial.id));
  const statusOf = (id: string) => {
    const tutorial = tutorials.find((entry) => entry.id === id)!;
    return hydrated ? tutorialStatus(state, id, tutorialRevision(tutorial)) : 'new';
  };
  const completed = tutorials.filter((tutorial) => statusOf(tutorial.id) === 'completed');
  const statusLabel = { new: t('center.status.new'), in_progress: t('center.status.inProgress'), completed: t('center.status.completed'), dismissed: t('center.status.dismissed') };

  return (
    <div className="flex min-w-0 flex-col gap-4" data-testid="help-center">
      <header>
        <h1 className="text-2xl font-semibold" data-guide="page-heading">{t('center.title')}</h1>
        <p className="mt-1 text-sm text-neutral-700">{t('center.intro')}</p>
        <p className="mt-1 text-sm font-medium">{t('identity')}</p>
      </header>

      {gettingStarted ? (
        <Card>
          <CardHeader><CardTitle>{t('center.gettingStarted')}</CardTitle></CardHeader>
          <CardContent>
            {gettingStarted.complete
              ? <p role="status" className="text-sm">{t('center.setupComplete')}</p>
              : <Link className="inline-flex min-h-11 items-center rounded-md bg-brand-600 px-4 text-sm font-medium text-white" href={`${gettingStarted.href}?${RESUME_QUERY}`}>{t('resume')}</Link>}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader><CardTitle>{t('center.learnPage')}</CardTitle></CardHeader>
        <CardContent><p className="text-sm text-neutral-700">{t('center.learnPageHint')}</p></CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{t('center.all')}</CardTitle></CardHeader>
        <CardContent>
          <ul className="flex flex-col divide-y divide-neutral-200" data-testid="help-tutorials">
            {tutorials.map((tutorial) => {
              const status = statusOf(tutorial.id);
              return (
                <li key={tutorial.id} className="flex flex-wrap items-center gap-2 py-2" data-tutorial-id={tutorial.id}>
                  <span className="min-w-0 flex-1 basis-40 text-sm font-medium">{copy(`${tutorial.id}.title`)}</span>
                  <span className="text-xs text-neutral-600">{statusLabel[status]}</span>
                  <Button type="button" size="sm" variant="outline" onClick={() => guidance.start(tutorial.id)}>
                    {status === 'new' ? t('start') : t('restart')}
                  </Button>
                </li>
              );
            })}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{t('center.completed')}</CardTitle></CardHeader>
        <CardContent>
          {completed.length === 0 ? <p className="text-sm text-neutral-700">{t('center.noneCompleted')}</p> : (
            <ul className="list-disc ps-5 text-sm">{completed.map((tutorial) => <li key={tutorial.id}>{copy(`${tutorial.id}.title`)}</li>)}</ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{t('center.preferences.title')}</CardTitle></CardHeader>
        <CardContent>
          <div className="flex items-center justify-between gap-3 text-sm">
            <span id="guidance-suggest-label">{t('center.preferences.suggest')}</span>
            <Switch aria-labelledby="guidance-suggest-label" checked={hydrated ? state.suggestions : true} onChange={(event) => { const checked = event.currentTarget.checked; guidance.update((s) => ({ ...s, suggestions: checked })); }} />
          </div>
          <p className="mt-1 text-xs text-neutral-600">{t('center.preferences.saved')}</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{t('center.faq.title')}</CardTitle></CardHeader>
        <CardContent>
          <dl className="flex flex-col gap-3 text-sm">
            {FAQ.map((key) => (
              <div key={key}>
                <dt className="font-medium">{t(`center.faq.${key}Q`)}</dt>
                <dd className="text-neutral-700">{t(`center.faq.${key}A`)}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{t('center.support.title')}</CardTitle></CardHeader>
        <CardContent className="flex flex-wrap gap-3 text-sm">
          <Link className="underline" href={supportHref}>{t('center.support.contact')}</Link>
          {reportHref ? <Link className="underline" href={reportHref}>{t('center.support.report')}</Link> : null}
        </CardContent>
      </Card>
    </div>
  );
}
