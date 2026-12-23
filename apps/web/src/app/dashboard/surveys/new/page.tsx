import { redirect } from 'next/navigation';
import type { BranchDto } from '@echo-grid-feedback/shared-types';
import { getActiveBusiness } from '@/lib/business';
import { apiFetch } from '@/lib/api-client';
import { getMyAccess } from '@/lib/permissions';
import { loadBusinessSurveyData, safeUuid } from '@/lib/business-surveys-data';
import type { SurveyDetailDto } from '@/lib/business-surveys-types';
import { SurveyBuilderWizard, type WizardInitial } from './survey-builder-wizard';

/** Surveys > New. `?template=<id>` pre-fills a starter; `?from=<surveyId>` starts a new version from an existing survey. */
export default async function NewSurveyPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const canManage = (await getMyAccess()).permissions.has('survey:manage');
  const branches = canManage ? await apiFetch<BranchDto[]>('/branches', { businessId: business.id, cache: 'no-store' }).catch(() => []) : [];
  const from = safeUuid(sp.from);
  let initial: WizardInitial | null = null;
  if (from && canManage) {
    const detail = await loadBusinessSurveyData<SurveyDetailDto>(`/surveys/${from}`);
    if (detail.status === 'ready' && detail.data.latest) {
      initial = {
        surveyId: detail.data.id,
        name: detail.data.name,
        title: detail.data.latest.title,
        description: detail.data.latest.description ?? '',
        ...(detail.data.format && detail.data.latest.formatConfig ? { format: detail.data.format as never, formatConfig: detail.data.latest.formatConfig as never } : {}),
        questions: detail.data.latest.questions.map((q) => ({ label: q.label, type: q.type as never, required: q.required, options: q.options ?? [] })),
      };
    }
  }
  const templateId = typeof sp.template === 'string' ? sp.template : null;
  return <SurveyBuilderWizard branches={branches.map((b) => ({ id: b.id, name: b.name }))} templateId={templateId} initial={initial} canManage={canManage} />;
}
