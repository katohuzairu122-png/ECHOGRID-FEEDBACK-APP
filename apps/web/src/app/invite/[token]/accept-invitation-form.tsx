'use client';

import { useActionState } from 'react';
import { useTranslations } from 'next-intl';
import { acceptInvitationAction, type AcceptInvitationState } from '@/lib/actions/team';
import { Button } from '@/components/ui';

const initialState: AcceptInvitationState = {};

export function AcceptInvitationForm({ token }: { token: string }) {
  const t = useTranslations('auth.teamInvitation');
  const [state, action, pending] = useActionState(
    acceptInvitationAction.bind(null, token),
    initialState,
  );

  return (
    <form action={action} className="flex flex-col gap-3">
      <Button className="w-full" type="submit" disabled={pending}>
        {pending ? t('accepting') : t('accept')}
      </Button>
      {state.errorCode && (
        <p role="alert" className="text-sm text-danger">
          {t(`errors.${state.errorCode}`)}
        </p>
      )}
    </form>
  );
}
