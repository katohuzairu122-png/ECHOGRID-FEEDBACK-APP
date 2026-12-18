'use client';

import { useActionState } from 'react';
import { useTranslations } from 'next-intl';
import { QUALITY_PRIORITIES, QUALITY_RETENTION_CLASSES } from '@echo-grid-feedback/shared-types';
import { Button, Input, Label, Select, Textarea } from '@/components/ui';
import { handleQualityReportAction, type QualityActionState } from '@/lib/actions/quality-workspace';
import type { QualityHandling } from '@/lib/quality-workspace';

const INITIAL: QualityActionState = {};

/** MASTER-05 handling: assignment, priority, one-way escalation, retention class and legal hold. The server enforces every rule; this only shapes the request. */
export function HandlingForm({ id, handling }: { id: string; handling: QualityHandling }) {
  const t = useTranslations('platform.console.quality');
  const [state, action, pending] = useActionState(handleQualityReportAction, INITIAL);
  const feedback = state.ok === 'saved' ? t('saved') : state.error === 'assignee' ? t('errAssignee') : state.error === 'irreversible' ? t('errIrreversible')
    : state.error === 'invalid' ? t('errInvalid') : state.error === 'unavailable' ? t('errUnavailable') : null;
  const escalated = handling.escalatedAt !== null;
  return (
    <section aria-labelledby={`hf-${id}`} className="flex flex-col gap-3 rounded-lg border border-neutral-300 bg-white p-4">
      <h2 id={`hf-${id}`} className="text-base font-semibold text-neutral-900">{t('handlingTitle')}</h2>
      <form action={action} className="flex flex-col gap-3" key={`${handling.priority}-${handling.retentionClass}-${handling.legalHold}-${escalated}-${handling.assigneeUserId ?? ''}`}>
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="priorityCurrent" value={handling.priority} />
        <input type="hidden" name="retentionCurrent" value={handling.retentionClass} />
        <input type="hidden" name="escalatedCurrent" value={String(escalated)} />
        <input type="hidden" name="legalHoldCurrent" value={String(handling.legalHold)} />
        <div>
          <Label htmlFor={`pr-${id}`}>{t('handlingPriority')}</Label>
          <Select id={`pr-${id}`} name="priority" defaultValue={handling.priority}>
            {QUALITY_PRIORITIES.map((p) => <option key={p} value={p}>{t(`priority${p}` as 'priorityLOW')}</option>)}
          </Select>
        </div>
        <div>
          <Label htmlFor={`as-${id}`}>{t('handlingAssignee')}</Label>
          <Input id={`as-${id}`} name="assigneeUserId" dir="ltr" defaultValue="" placeholder={handling.assigneeUserId ?? ''} />
        </div>
        <div>
          <Label htmlFor={`rc-${id}`}>{t('handlingRetention')}</Label>
          <Select id={`rc-${id}`} name="retentionClass" defaultValue={handling.retentionClass}>
            {QUALITY_RETENTION_CLASSES.map((c) => <option key={c} value={c}>{t(`class${c}` as 'classSTANDARD')}</option>)}
          </Select>
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="escalated" defaultChecked={escalated} disabled={escalated} />{t('handlingEscalate')}{escalated && <span className="ms-2 text-neutral-700">· {t('escalatedBadge')}</span>}</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="legalHold" defaultChecked={handling.legalHold} />{t('handlingLegalHold')}</label>
        <div>
          <Label htmlFor={`rs-${id}`}>{t('handlingReason')}</Label>
          <Textarea id={`rs-${id}`} name="reason" maxLength={1000} defaultValue="" />
        </div>
        <Button type="submit" disabled={pending}>{t('handlingSubmit')}</Button>
      </form>
      <div role="status" aria-live="polite" className="min-h-5 text-sm">{feedback}</div>
    </section>
  );
}
