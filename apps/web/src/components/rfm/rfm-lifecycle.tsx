'use client';

import { useActionState } from 'react';
import { useTranslations } from 'next-intl';
import { rfmAction, type RfmState } from '@/lib/actions/rfm';

/** Activate or archive one configuration version. Both change which segmentation is live, so each needs an explicit confirmation. */
export function RfmLifecycle({ configId, status }: { configId: string; status: 'draft' | 'active' | 'archived' }) {
  const t = useTranslations('loyalty.rfmSegments.lifecycle');
  const [state, action, pending] = useActionState<RfmState, FormData>(rfmAction, {});
  if (status === 'archived') return null;
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="configId" value={configId} />
      <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="confirm" value="yes" />{t('confirm')}</label>
      {status === 'draft' ? <button type="submit" name="intent" value="activate" disabled={pending} className="h-8 rounded-md bg-brand-600 px-3 text-xs font-medium text-white">{t('activate')}</button> : null}
      <button type="submit" name="intent" value="archive" disabled={pending} className="h-8 rounded-md border border-neutral-300 px-3 text-xs font-medium">{t('archive')}</button>
      {state.errorCode ? <span role="alert" className="text-xs text-red-700">{t(`error.${state.errorCode}`)}</span> : null}
    </form>
  );
}
