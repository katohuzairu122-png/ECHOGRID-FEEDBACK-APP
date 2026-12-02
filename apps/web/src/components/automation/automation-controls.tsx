'use client';

import { useActionState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { automationAction, type AutomationState } from '@/lib/actions/automation';

type Intent = 'enable' | 'pause' | 'archive' | 'cancel';

/** Lifecycle buttons for one workflow or run. Every change needs an explicit confirmation tick; the API decides whether it is allowed. */
export function AutomationControls({ id, intents }: { id: string; intents: Intent[] }) {
  const t = useTranslations('loyalty.automationBuilder');
  const [state, action, pending] = useActionState<AutomationState, FormData>(automationAction, {});
  if (intents.length === 0) return null;
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <label className="flex items-center gap-1 text-xs">
        <input type="checkbox" name="confirm" value="yes" /> {t('confirm')}
      </label>
      {intents.map((i) => <Button key={i} type="submit" name="intent" value={i} variant="outline" disabled={pending}>{t(`intents.${i}`)}</Button>)}
      {state.errorCode ? <span role="alert" className="text-xs text-red-700">{t(`errors.${state.errorCode}`)}{state.errorCode === 'LOOP' && state.detail ? ` ${state.detail}` : ''}</span> : null}
    </form>
  );
}
