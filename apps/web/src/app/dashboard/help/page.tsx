import { getTranslations } from 'next-intl/server';
import { HelpTutorials } from '@/components/guidance/help-tutorials';
import { classifyWorkspace, getMyAccess } from '@/lib/permissions';

/** UGS-01G: Help & Tutorials for business staff, reached from the Menu. Role-filtered on the client from the same permission set the navigation uses. */
export default async function BusinessHelpPage() {
  const t = await getTranslations('guidance.help');
  const access = await getMyAccess();
  const continueHref = classifyWorkspace(access) === 'management' && access.permissions.has('loyalty:accounts:view') ? '/dashboard/loyalty' : undefined;
  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-2xl font-semibold text-neutral-900">{t('title')}</h1>
        <p className="text-sm text-neutral-600">{t('subtitle')}</p>
      </header>
      <HelpTutorials {...(continueHref ? { continueHref } : {})} />
    </div>
  );
}
