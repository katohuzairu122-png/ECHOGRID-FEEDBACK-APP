'use client';

import { useActionState, useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { reportPostAction, type ReportState } from '@/lib/actions/community-reports';
import { REPORT_REASONS } from '@/lib/community-report';
import styles from '../community-sections.module.css';

const INITIAL: ReportState = {};

/**
 * Report one business post. A confirmation step (the reason form) precedes sending; the button is disabled while a report is in flight, and after a
 * successful report it stays closed for this post so it cannot be repeated by accident. The reporter is never shown to the business and the answer
 * is generic. The server enforces the real limits.
 */
export function ReportPost({ handle }: { handle: string }) {
  const t = useTranslations('loyalty.customer.community.report');
  const id = useId();
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(reportPostAction, INITIAL);
  if (state.ok) return <p role="status" data-testid="report-sent">{t('sent')}</p>;
  if (!open) {
    return (
      <button type="button" className={styles.action} aria-expanded={false} aria-controls={id} onClick={() => setOpen(true)} data-testid="report-open">
        {t('action')}
      </button>
    );
  }
  return (
    <form action={action} id={id} aria-labelledby={`${id}-t`} data-testid="report-form">
      <input type="hidden" name="handle" value={handle} />
      <h4 id={`${id}-t`}>{t('title')}</h4>
      <p>{t('intro')}</p>
      <fieldset disabled={pending}>
        <legend className="sr-only">{t('title')}</legend>
        {REPORT_REASONS.map((reason) => (
          <label key={reason} style={{ display: 'block' }}>
            <input type="radio" name="reason" value={reason} required /> {t(`reasons.${reason}`)}
          </label>
        ))}
      </fieldset>
      <label htmlFor={`${id}-note`}>{t('noteLabel')}</label>
      <textarea id={`${id}-note`} name="note" maxLength={500} rows={3} disabled={pending} style={{ display: 'block', width: '100%' }} />
      {state.error ? <p role="alert" data-testid="report-error">{t(state.error === 'limit' ? 'errLimit' : state.error === 'gone' ? 'errGone' : 'errFailed')}</p> : null}
      <button type="submit" className={styles.action} disabled={pending}>{t('submit')}</button>{' '}
      <button type="button" className={styles.action} disabled={pending} onClick={() => setOpen(false)}>{t('cancel')}</button>
    </form>
  );
}
