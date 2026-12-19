import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { getActiveBusiness } from '@/lib/business';
import { programmeGate } from '@/lib/workspace-guard';
import { apiFetch } from '@/lib/api-client';
import { ApiError } from '@/lib/api-error';
import type { RunDto, WorkflowDto } from '@/lib/automation';
import { LoyaltySubnav } from '../loyalty-subnav';
import { WorkflowBuilder } from '@/components/automation/workflow-builder';
import { AutomationControls } from '@/components/automation/automation-controls';

/** CONT-08: Loyalty > Automation. The API flag AUTOMATION_ENABLED gates the whole feature; a 404 renders the "not available" state (fail closed). */
export default async function LoyaltyAutomationPage() {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const blocked = await programmeGate();
  if (blocked) return blocked;

  const t = await getTranslations('loyalty.automationBuilder');
  let workflows: WorkflowDto[] | null = null;
  let runs: RunDto[] = [];
  try {
    workflows = await apiFetch<WorkflowDto[]>('/automation/workflows', { businessId: business.id });
    runs = await apiFetch<RunDto[]>('/automation/runs', { businessId: business.id });
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 404)) throw error;
    workflows = null;
  }
  const names = new Map((workflows ?? []).map((w) => [w.id, w.name]));

  return (
    <div className="flex flex-col gap-6">
      <header>
        <p data-business-eyebrow="" className="text-sm text-neutral-500">{business.name}</p>
        <h1 className="text-2xl font-semibold text-neutral-900">{t('title')}</h1>
        <p className="text-sm text-neutral-600">{t('subtitle')}</p>
      </header>
      <LoyaltySubnav />
      {workflows === null ? (
        <p role="status" className="rounded-md border p-4 text-sm">{t('unavailable')}</p>
      ) : (
        <>
          <section aria-labelledby="wf-list" className="flex flex-col gap-3">
            <h2 id="wf-list" className="text-lg font-medium">{t('listTitle')}</h2>
            {workflows.length === 0 ? <p className="text-sm text-neutral-600">{t('empty')}</p> : (
              <ul className="flex flex-col gap-2">
                {workflows.map((w) => (
                  <li key={w.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3">
                    <div>
                      <p className="font-medium">{w.name}</p>
                      <p className="text-xs text-neutral-500">{t(`triggers.${w.trigger}` as never)} · {t(`status.${w.status}`)}</p>
                    </div>
                    <AutomationControls id={w.id} intents={w.status === 'draft' || w.status === 'paused' ? ['enable', 'archive'] : w.status === 'enabled' ? ['pause', 'archive'] : []} />
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section aria-labelledby="wf-new" className="flex flex-col gap-3">
            <h2 id="wf-new" className="text-lg font-medium">{t('newTitle')}</h2>
            <WorkflowBuilder />
          </section>
          <section aria-labelledby="wf-runs" className="flex flex-col gap-3">
            <h2 id="wf-runs" className="text-lg font-medium">{t('runsTitle')}</h2>
            {runs.length === 0 ? <p className="text-sm text-neutral-600">{t('noRuns')}</p> : (
              <ul className="flex flex-col gap-2">
                {runs.slice(-20).reverse().map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm">
                    <span>{names.get(r.workflowId) ?? '—'} · {t(`runStatus.${r.status}`)} · {t('stepNumber', { n: r.stepIndex + 1 })}</span>
                    <AutomationControls id={r.id} intents={r.status === 'waiting' ? ['cancel'] : []} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
