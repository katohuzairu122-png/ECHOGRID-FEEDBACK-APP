import { getTranslations } from 'next-intl/server';
import type { BranchDto, FeedbackFormDraftInput, PublicFeedbackForm } from '@echo-grid-feedback/shared-types';
import { apiFetch } from '@/lib/api-client';
import { getActiveBusiness } from '@/lib/business';
import { redirect } from 'next/navigation';
import { FormBuilder } from './form-builder';
import { AssignFormButton } from './assign-form-button';

export default async function FeedbackFormsPage() {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const [forms, branches, t, templates, saved] = await Promise.all([
    apiFetch<PublicFeedbackForm[]>('/feedback-forms', { businessId: business.id }),
    apiFetch<BranchDto[]>('/branches', { businessId: business.id }),
    getTranslations('feedback.formWorkspace'),
    getTranslations('dashboard.surveys.templates'),
    // The caller's own work-in-progress form, if any. Optional: an unreadable draft never blocks the page.
    apiFetch<{ draft: FeedbackFormDraftInput | null }>('/feedback-forms/draft', { businessId: business.id }).catch(() => ({ draft: null })),
  ]);
  return <div className="space-y-6"><div><h1 className="text-2xl font-semibold">{t('title')}</h1><p className="text-sm text-neutral-500">{t('description')}</p></div><FormBuilder {...(saved.draft ? { initialDraft: saved.draft } : {})} />
    <div className="space-y-3">{forms.map((form) => <div key={form.versionId} className="rounded-lg border bg-white p-4"><h2 className="font-semibold">{form.name} · v{form.version}</h2><p className="text-sm text-neutral-500">{templates('questionsCount', { count: form.questions.length })}</p><div className="mt-3 flex flex-wrap gap-2">{branches.map((branch) => <AssignFormButton key={branch.id} branchId={branch.id} versionId={form.versionId} branchName={branch.name} />)}</div><details className="mt-4"><summary className="cursor-pointer text-sm font-medium">{t('newVersion')}</summary><div className="mt-3"><FormBuilder formId={form.formId} initialName={form.name} initialQuestions={form.questions.map((q) => ({ key: q.key, label: q.label, type: q.type, required: q.required, ...(q.options ? { options: q.options } : {}) }))} /></div></details></div>)}</div>
  </div>;
}
