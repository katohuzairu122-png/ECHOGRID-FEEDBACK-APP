'use client';

import { useActionState } from 'react';
import { useTranslations } from 'next-intl';
import { kioskTerminalAction, type KioskTerminalState } from '@/lib/actions/kiosk-terminals';

/** Revokes one terminal (terminalId) or every terminal of the business (no terminalId). Revocation is final and takes effect on the terminal's next request, so it needs explicit confirmation. */
export function KioskRevoke({ terminalId }: { terminalId?: string }) {
  const t = useTranslations('loyalty.kioskTerminals.revoke');
  const [state, action, pending] = useActionState<KioskTerminalState, FormData>(kioskTerminalAction, {});
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      {terminalId ? <input type="hidden" name="terminalId" value={terminalId} /> : null}
      <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="confirm" value="yes" />{terminalId ? t('confirmOne') : t('confirmAll')}</label>
      <button type="submit" name="intent" value={terminalId ? 'revoke' : 'revokeAll'} disabled={pending} className="h-8 rounded-md border border-red-300 px-3 text-xs font-medium text-red-700">{terminalId ? t('one') : t('all')}</button>
      {state.errorCode ? <span role="alert" className="text-xs text-red-700">{t(`error.${state.errorCode}`)}</span> : null}
    </form>
  );
}
