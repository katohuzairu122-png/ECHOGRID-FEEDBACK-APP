import { getTranslations } from 'next-intl/server';
import { ApiError, apiFetch } from '@/lib/api-client';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { Badge } from '@/components/ui';

/** PCC-18D: read-only catalogue of runtime controls and who may change them. It never changes a control. */
interface ControlRow { key: string; class: string; enabled: boolean; runtimeWritable: boolean }
const CLASS_KEY = {
  READ_ONLY: 'classReadOnly', OWNER_APPROVAL_REQUIRED: 'classOwnerApproval', DEPLOYMENT_ONLY: 'classDeployment', OPERATIONAL: 'classOperational', RESTRICTED: 'classRestricted', PROHIBITED_RUNTIME_WRITE: 'classProhibited',
} as const;

export async function ControlCatalogue() {
  const [t, to, tc, tw] = await Promise.all([
    getTranslations('platform.console.config'), getTranslations('platform.console.overview'), getTranslations('platform.console.cc'), getTranslations('platform.console.workspaces'),
  ]);
  let data: { runtimeWriteAllowList: string[]; controls: ControlRow[] } | null = null;
  try {
    data = await apiFetch<{ runtimeWriteAllowList: string[]; controls: ControlRow[] }>('/platform/configuration', { cache: 'no-store' });
  } catch (error) {
    rethrowControlFlow(error);
    if (!(error instanceof ApiError)) throw error;
  }
  return (
    <div className="flex flex-col gap-6" data-testid="configuration">
      <div>
        <h2 className="text-xl font-semibold text-neutral-900">{tw('configuration')}</h2>
        <p className="text-sm text-neutral-600">{t('note')}</p>
      </div>
      {data === null ? (
        <p role="status" className="text-sm text-neutral-600" data-testid="configuration-unavailable">{tc('unavailable')}</p>
      ) : (
        <>
          {data.runtimeWriteAllowList.length === 0 ? <p className="text-sm font-medium text-neutral-800" data-testid="allow-list-empty">{t('allowListEmpty')}</p> : null}
          {/* A scrollable region must be reachable by keyboard (WCAG 2.1.1): focusable, named, with a visible focus ring. */}
          <div className="overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900" tabIndex={0} role="region" aria-label={tw('configuration')}>
            <table className="w-full min-w-[32rem] text-left text-sm">
              <caption className="sr-only">{tw('configuration')}</caption>
              <thead><tr className="border-b border-neutral-200 text-neutral-600"><th scope="col" className="py-2 pe-3">{t('control')}</th><th scope="col" className="py-2 pe-3">{t('class')}</th><th scope="col" className="py-2 pe-3">{t('state')}</th><th scope="col" className="py-2">{t('runtimeChange')}</th></tr></thead>
              <tbody>
                {data.controls.map((c) => (
                  <tr key={c.key} className="border-b border-neutral-100" data-testid="control-row">
                    <th scope="row" className="py-2 pe-3 font-mono text-xs font-normal text-neutral-900" dir="ltr">{c.key}</th>
                    <td className="py-2 pe-3">{t((CLASS_KEY[c.class as keyof typeof CLASS_KEY] ?? 'classReadOnly'))}</td>
                    <td className="py-2 pe-3"><Badge variant={c.enabled ? 'success' : 'neutral'}>{c.enabled ? to('on') : to('off')}</Badge></td>
                    <td className="py-2">{c.runtimeWritable ? '' : t('notPermitted')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
