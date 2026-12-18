'use client';

import { useActionState } from 'react';
import { useTranslations } from 'next-intl';
import { decideSanctionAppealAction, type AppealDecisionState } from '@/lib/actions/platform-customers';
import { Button, Label, Select, Textarea } from '@/components/ui';

const initialState: AppealDecisionState = {};

export function AppealDecisionForm({ appealId }: { appealId: string }) {
  const t = useTranslations('platform.customers.appeals.form');
  const [state, action, pending] = useActionState(decideSanctionAppealAction.bind(null, appealId), initialState);
  return (
    <form action={action} className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="outcome">{t('outcomeLabel')}</Label>
        <Select id="outcome" name="outcome" defaultValue="upheld" required>
          <option value="upheld">{t('upheld')}</option>
          <option value="overturned">{t('overturned')}</option>
        </Select>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="reason">{t('reasonLabel')}</Label>
        <Textarea id="reason" name="reason" required maxLength={500} />
      </div>
      <p className="text-xs text-neutral-500">{t('overturnNote')}</p>
      {state.error && <p role="alert" className="text-sm text-danger">{state.error}</p>}
      {state.success && <p role="status" className="text-sm text-success">{t('success')}</p>}
      <Button type="submit" disabled={pending} className="self-start">{pending ? t('saving') : t('submit')}</Button>
    </form>
  );
}
