'use client';

import { useActionState, useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Badge, Button, Label, Textarea } from '@/components/ui';
import { reopenOwnQualityReportAction, type QualityActionState } from '@/lib/actions/quality-workspace';
import type { OwnQualityReport } from '@/lib/quality-workspace';

const INITIAL: QualityActionState = {};

function Reopen({ id, plane }: { id: string; plane: 'customer' | 'staff' }) {
  const t = useTranslations('common.reportIssue.history');
  const [state, action, pending] = useActionState(reopenOwnQualityReportAction.bind(null, plane), INITIAL);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [epoch, setEpoch] = useState(0);
  useEffect(() => { if (state.ok) { setNote(''); setOpen(false); } setEpoch((n) => n + 1); }, [state]);
  const msg = state.ok === 'reopened' ? t('reopened') : state.error ? t('reopenFailed') : null;
  return (
    <div className="mt-2">
      {!open ? <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>{t('reopen')}</Button> : (
        <form key={epoch} action={action} className="flex flex-col gap-2">
          <input type="hidden" name="id" value={id} />
          <Label htmlFor={`rn-${id}`}>{t('reopenNote')}</Label>
          <Textarea id={`rn-${id}`} name="note" value={note} required minLength={5} maxLength={500} onChange={(e) => setNote(e.target.value)} />
          <Button type="submit" size="sm" disabled={pending}>{t('reopenSend')}</Button>
        </form>
      )}
      <div role="status" aria-live="polite" className="min-h-5 text-sm">{msg}</div>
    </div>
  );
}

/** The reporter's own reports: status, dates and the latest public message from the team. Nothing internal is ever in this data. */
export function ReportHistory({ reports, plane }: { reports: OwnQualityReport[]; plane: 'customer' | 'staff' }) {
  const t = useTranslations('common.reportIssue');
  const format = useFormatter();
  if (reports.length === 0) return <p role="status" className="text-sm text-neutral-700">{t('history.empty')}</p>;
  return (
    <ul className="flex flex-col gap-3" aria-label={t('history.title')}>
      {reports.map((r) => (
        <li key={r.id} className="rounded-lg border border-neutral-300 bg-white p-4 text-sm" data-testid="own-report">
          <p className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{t(`categories.${r.category}` as 'categories.OTHER')}</span>
            <Badge variant="brand">{t(`statuses.${r.status}` as 'statuses.SUBMITTED')}</Badge>
          </p>
          <p className="mt-1 text-xs text-neutral-700">{t('history.sent', { date: format.dateTime(new Date(r.createdAt), { dateStyle: 'medium' }) })}</p>
          {r.publicMessage && <p className="mt-2"><span className="text-neutral-700">{t('history.teamMessage')}: </span>{r.publicMessage}</p>}
          {r.canReopen && <Reopen id={r.id} plane={plane} />}
        </li>
      ))}
    </ul>
  );
}
