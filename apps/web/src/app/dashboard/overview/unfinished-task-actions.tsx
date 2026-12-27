'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { setReminderAction } from '@/lib/actions/guided';
import { Button } from '@/components/ui';

/** Snooze or dismiss one unfinished-work row. Only the workflow key is sent; the row disappears after the server refreshes. */
export function UnfinishedTaskActions({ workflow }: { workflow: string }) {
  const t = useTranslations('dashboard.overview.unfinished');
  const [pending, start] = useTransition();
  const [failed, setFailed] = useState(false);
  const run = (action: 'snooze' | 'dismiss') => start(async () => { setFailed(Boolean((await setReminderAction(workflow, action)).error)); });
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" variant="secondary" className="min-h-11" disabled={pending} onClick={() => run('snooze')}>{t('snooze')}</Button>
      <Button type="button" variant="secondary" className="min-h-11" disabled={pending} onClick={() => run('dismiss')}>{t('dismiss')}</Button>
      {failed ? <p role="alert" className="text-sm text-danger">{t('actionError')}</p> : null}
    </div>
  );
}
