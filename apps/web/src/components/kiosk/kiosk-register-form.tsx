'use client';

import { useActionState } from 'react';
import { useTranslations } from 'next-intl';
import { kioskTerminalAction, type KioskTerminalState } from '@/lib/actions/kiosk-terminals';

/** Registers a terminal for one branch. The credential is shown once, here, and is never stored by this screen. */
export function KioskRegisterForm({ branches }: { branches: { id: string; name: string }[] }) {
  const t = useTranslations('loyalty.kioskTerminals.register');
  const [state, action, pending] = useActionState<KioskTerminalState, FormData>(kioskTerminalAction, {});
  return (
    <div className="flex flex-col gap-3">
      <form action={action} className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm">{t('label')}
          <input name="label" required maxLength={60} className="h-10 rounded-md border border-neutral-300 px-3" />
        </label>
        <label className="flex flex-col gap-1 text-sm">{t('branch')}
          <select name="branchId" required defaultValue="" className="h-10 rounded-md border border-neutral-300 px-3">
            <option value="" disabled>{t('choose')}</option>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </label>
        <button type="submit" name="intent" value="register" disabled={pending} className="h-10 rounded-md bg-brand-600 px-4 text-sm font-medium text-white">{t('submit')}</button>
      </form>
      {state.errorCode ? <p role="alert" className="text-sm text-red-700">{t(`error.${state.errorCode}`)}</p> : null}
      {state.credential ? (
        <div role="status" className="rounded-md border border-amber-300 bg-amber-50 text-amber-900 p-3 text-sm" data-testid="kiosk-credential">
          <p className="font-medium">{t('credentialTitle')}</p>
          <p>{t('credentialWarning')}</p>
          <code dir="ltr" className="mt-2 block break-all rounded bg-white p-2 text-xs">{state.credential}</code>
        </div>
      ) : null}
    </div>
  );
}
