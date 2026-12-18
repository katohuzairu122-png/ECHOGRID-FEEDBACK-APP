'use client';

import { useActionState } from 'react';
import { useTranslations } from 'next-intl';
import { reviewAccountReportAction, type AccountReportReviewState } from '@/lib/actions/platform-customers';
import { Button, Label, Select, Textarea } from '@/components/ui';

const initialState: AccountReportReviewState = {};

/** Only mounted for an open report and an administrator; the API re-checks both. */
export function ReportReviewForm({ reportId }: { reportId: string }) {
  const [state, formAction, pending] = useActionState(reviewAccountReportAction.bind(null, reportId), initialState);
  const t = useTranslations('platform.customers.reports.form');
  return (
    <form action={formAction} className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="outcome">{t('outcomeLabel')}</Label>
        <Select id="outcome" name="outcome" defaultValue="reviewed" required>
          <option value="reviewed">{t('reviewed')}</option>
          <option value="dismissed">{t('dismissed')}</option>
        </Select>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="reason">{t('reasonLabel')}</Label>
        <Textarea id="reason" name="reason" required maxLength={300} />
      </div>
      <p className="text-xs text-neutral-500">{t('evidenceOnly')}</p>
      {state.error && <p role="alert" className="text-sm text-danger">{state.error}</p>}
      {state.success && <p role="status" className="text-sm text-success">{t('success')}</p>}
      <Button type="submit" disabled={pending} className="self-start">{pending ? t('saving') : t('submit')}</Button>
    </form>
  );
}
