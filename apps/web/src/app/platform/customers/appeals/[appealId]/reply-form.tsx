'use client';

import { useActionState } from 'react';
import { useTranslations } from 'next-intl';
import { replyToAppealAction, type AppealReplyState } from '@/lib/actions/platform-customers';
import { Button, Label, Textarea } from '@/components/ui';

const initialState: AppealReplyState = {};

export function AppealReplyForm({ appealId }: { appealId: string }) {
  const t = useTranslations('platform.customers.appeals.messages');
  const [state, action, pending] = useActionState(replyToAppealAction.bind(null, appealId), initialState);
  return (
    <form action={action} className="flex flex-col gap-2">
      <Label htmlFor="appeal-reply">{t('replyLabel')}</Label>
      <Textarea id="appeal-reply" name="body" required maxLength={1000} />
      {state.error && <p role="alert" className="text-sm text-danger">{state.error}</p>}
      {state.success && <p role="status" className="text-sm text-success">{t('sent')}</p>}
      <Button type="submit" disabled={pending} className="self-start">{t('send')}</Button>
    </form>
  );
}
