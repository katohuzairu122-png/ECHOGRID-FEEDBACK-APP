'use client';

import { useActionState } from 'react';
import { useTranslations } from 'next-intl';
import { integrationAction, type IntegrationActionState } from '@/lib/actions/integrations';
import type { IntegrationDto } from '@/lib/integrations';
import { availableActions } from '@/lib/integrations';

/**
 * Controls for one provider row. Only actions the server would allow are offered. The only free-text field is a credential REFERENCE NAME (never a secret); the server refuses
 * secret-shaped values. Disable and disconnect need an explicit confirmation. A synthetic test never contacts the provider.
 */
export function IntegrationControls({ integration }: { integration: Pick<IntegrationDto, 'providerId' | 'state' | 'sandboxCapable' | 'movesMoney'> }) {
  const t = useTranslations('loyalty.integrationsCentre.controls');
  const [state, action, pending] = useActionState<IntegrationActionState, FormData>(integrationAction, {});
  const actions = availableActions(integration);
  if (actions.length === 0) return <p className="text-xs text-neutral-500" data-testid="integration-no-actions">{t('noActions')}</p>;
  const btn = 'h-8 rounded-md border px-3 text-xs font-medium disabled:opacity-60';
  return (
    <form action={action} className="flex flex-col gap-2" data-testid="integration-controls">
      <input type="hidden" name="providerId" value={integration.providerId} />
      {actions.includes('request_activation') ? (
        <label className="flex flex-col gap-1 text-xs">{t('credentialRefLabel')}
          <input name="credentialRef" autoComplete="off" spellCheck={false} maxLength={64} placeholder={t('credentialRefPlaceholder')} className="h-8 rounded-md border px-2 text-sm" dir="ltr" />
          <span className="text-neutral-500">{t('credentialRefHelp')}</span>
        </label>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        {actions.includes('connect_sandbox') ? <button type="submit" name="intent" value="connect_sandbox" disabled={pending} className={btn}>{t('connectSandbox')}</button> : null}
        {actions.includes('request_activation') ? <button type="submit" name="intent" value="request_activation" disabled={pending} className={btn}>{t('requestActivation')}</button> : null}
        {actions.includes('test') ? <button type="submit" name="intent" value="test" disabled={pending} className={btn}>{t('test')}</button> : null}
      </div>
      {actions.includes('disable') || actions.includes('disconnect') ? (
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="confirm" value="yes" />{t('confirm')}</label>
          {actions.includes('disable') ? <button type="submit" name="intent" value="disable" disabled={pending} className={`${btn} border-red-300 text-red-700`}>{t('disable')}</button> : null}
          {actions.includes('disconnect') ? <button type="submit" name="intent" value="disconnect" disabled={pending} className={`${btn} border-red-300 text-red-700`}>{t('disconnect')}</button> : null}
        </div>
      ) : null}
      {state.errorCode ? <p role="alert" className="text-xs text-red-700">{t(`error.${state.errorCode}`)}</p> : null}
      {state.done === 'test' ? <p role="status" className="text-xs" data-testid="integration-test-result">{state.testOk ? t('testPassed') : t('testFailed', { reason: t(`reason.${state.testDetail ?? 'UNKNOWN'}`) })}</p> : null}
      {state.done && state.done !== 'test' ? <p role="status" className="text-xs text-green-700">{t('saved')}</p> : null}
    </form>
  );
}
