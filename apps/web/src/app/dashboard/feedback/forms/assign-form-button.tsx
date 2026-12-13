'use client';

import { useActionState } from 'react';
import { useTranslations } from 'next-intl';
import {
  assignFeedbackFormAction,
  type AssignFeedbackFormState,
} from '@/lib/actions/feedback-forms';
import { Button } from '@/components/ui';

const initialState: AssignFeedbackFormState = {};

export function AssignFormButton({
  branchId,
  versionId,
  branchName,
}: {
  branchId: string;
  versionId: string;
  branchName: string;
}) {
  const t = useTranslations('feedback.formWorkspace');
  const [state, action, pending] = useActionState(
    assignFeedbackFormAction.bind(null, branchId, versionId),
    initialState,
  );

  return (
    <form action={action} className="flex flex-col items-start gap-1">
      <Button type="submit" variant="outline" disabled={pending}>
        {pending ? t('assigning') : t('assign', { name: branchName })}
      </Button>
      {state.success && (
        <p role="status" className="text-xs font-medium text-brand-700">
          {t('assigned')}
        </p>
      )}
      {state.error && (
        <p role="alert" className="text-xs text-danger">
          {t(`errors.${state.error}`)}
        </p>
      )}
    </form>
  );
}
