'use client';

import { useActionState } from 'react';
import { useTranslations } from 'next-intl';
import { submitSanctionAppealAction, type SanctionAppealState } from '@/lib/actions/customer-appeals';
import { Button, Label, Textarea } from '@/components/ui';

const initialState: SanctionAppealState = {};

export function AppealForm({ sanctionId }: { sanctionId: string }) {
  const t = useTranslations('loyalty.customer.appeals');
  const [state, action, pending] = useActionState(submitSanctionAppealAction.bind(null, sanctionId), initialState);
  const id = `statement-${sanctionId}`;
  return (
    <form action={action} className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={id}>{t('statementLabel')}</Label>
        <Textarea id={id} name="statement" required minLength={10} maxLength={1000} />
      </div>
      {state.error && <p role="alert" className="text-sm text-danger">{t(`errors.${state.error}`)}</p>}
      {state.submitted && <p role="status" className="text-sm text-success">{t('submitted')}</p>}
      <Button type="submit" disabled={pending} className="self-start">{pending ? t('sending') : t('submit')}</Button>
    </form>
  );
}
