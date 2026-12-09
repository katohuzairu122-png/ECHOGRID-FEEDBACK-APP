'use client';

import { useActionState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { surveyLifecycleAction, type SurveyActionState } from '@/lib/actions/business-surveys';

/** One lifecycle step (pause, close, open) for a survey or campaign. Closing is permanent, so it asks first. */
export function LifecycleButton({ kind, id, op, label, name }: { kind: 'survey' | 'campaign'; id: string; op: 'activate' | 'pause' | 'close'; label: string; name: string }) {
  const t = useTranslations('dashboard.surveys');
  const router = useRouter();
  const [state, action, pending] = useActionState<SurveyActionState, FormData>(surveyLifecycleAction, {});
  useEffect(() => {
    if (state.ok) router.refresh();
  }, [state.ok, router]);
  return (
    <form
      action={action}
      onSubmit={(event) => {
        if (op === 'close' && !window.confirm(t('lifecycle.confirmClose', { name }))) event.preventDefault();
      }}
      className="inline-flex flex-col items-start gap-1"
    >
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="op" value={op} />
      <button type="submit" disabled={pending} aria-label={`${label}: ${name}`} className="min-h-11 rounded-md border border-neutral-300 px-3 text-sm font-medium disabled:opacity-60">
        {pending ? t('lifecycle.working') : label}
      </button>
      {state.error ? <span role="alert" className="text-xs text-red-700">{t(`errors.${state.error}`)}</span> : null}
    </form>
  );
}
