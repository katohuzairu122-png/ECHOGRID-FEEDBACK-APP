'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Button, buttonVariants } from '@/components/ui';
import { progressFor } from '@/lib/guidance/store';
import { useGuidance } from './guidance-provider';

/**
 * UGS-01G: Help & Tutorials, reached from the existing Menu (not a new top-level module). Lists only tutorials the current role may use,
 * restarts a tutorial without touching operational activation, and keeps the suggestion preference.
 */
export function HelpTutorials({ continueHref }: { continueHref?: string }) {
  const g = useGuidance();
  const t = useTranslations('guidance.help');
  const tt = useTranslations('guidance');
  const router = useRouter();
  if (!g) return null;
  const rows = g.available.map((tutorial) => ({ tutorial, progress: progressFor(g.state, tutorial.id, tutorial.version) }));
  const status = (s?: { status: string }) => tt(`help.status.${s?.status ?? 'new'}`);
  const run = (id: string, startRoute: string, fromStep = 0) => { g.start(id, fromStep); router.push(startRoute); };

  return (
    <div className="flex flex-col gap-6">
      {continueHref ? (
        <section aria-labelledby="help-started" className="flex flex-col gap-2">
          <h2 id="help-started" className="font-semibold">{t('gettingStarted')}</h2>
          <Link href={continueHref} className={`${buttonVariants({ variant: 'outline' })} self-start`}>{t('continueSetup')}</Link>
        </section>
      ) : null}
      <section aria-labelledby="help-tutorials" className="flex flex-col gap-2">
        <h2 id="help-tutorials" className="font-semibold">{t('tutorials')}</h2>
        {rows.length === 0 ? <p className="text-sm text-neutral-700">{t('none')}</p> : (
          <ul className="flex flex-col gap-2">
            {rows.map(({ tutorial, progress }) => (
              <li key={tutorial.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-200 p-3">
                <div>
                  <p className="text-sm font-medium">{tt(`tutorials.${tutorial.id}.title`)}</p>
                  <p className="text-xs text-neutral-600">{status(progress)}</p>
                </div>
                <Button type="button" size="sm" variant="outline" onClick={() => run(tutorial.id, tutorial.startRoute, progress?.status === 'in_progress' ? progress.step : 0)}>
                  {progress?.status === 'completed' ? t('restart') : progress?.status === 'in_progress' ? t('continue') : t('start')}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="help-prefs" className="flex flex-col gap-2">
        <h2 id="help-prefs" className="font-semibold">{t('preferences')}</h2>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={g.state.suggestionsDisabled} onChange={(e) => g.update({ suggestionsDisabled: e.target.checked })} />
          {t('disableSuggestions')}
        </label>
        <p className="text-xs text-neutral-600">{t('restartNote')}</p>
      </section>
      <section aria-labelledby="help-faq" className="flex flex-col gap-2">
        <h2 id="help-faq" className="font-semibold">{t('faq')}</h2>
        <dl className="flex flex-col gap-2 text-sm">
          <div><dt className="font-medium">{t('faq1q')}</dt><dd className="text-neutral-700">{t('faq1a')}</dd></div>
          <div><dt className="font-medium">{t('faq2q')}</dt><dd className="text-neutral-700">{t('faq2a')}</dd></div>
        </dl>
        <div className="flex flex-wrap gap-2">
          <Link href="/support" className={buttonVariants({ variant: 'outline', size: 'sm' })}>{t('support')}</Link>
          <Link href="/support" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>{t('report')}</Link>
        </div>
      </section>
    </div>
  );
}
