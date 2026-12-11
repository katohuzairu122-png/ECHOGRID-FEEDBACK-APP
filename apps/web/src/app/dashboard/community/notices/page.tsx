import { redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { getActiveBusiness } from '@/lib/business';
import { getBusinessNotices } from '@/lib/business-notices';
import { communityHubGate } from '@/lib/workspace-guard';
import { OverviewPanel, WorkspaceState } from '@/components/workspace/overview-components';
import { ResponsibilityNotice } from '../responsibility-notice';
import { NoticeList } from './notice-list';

/**
 * Moderation notices (COMMUNITY-SCREEN-WEB-01): decisions about the business's posts, with the action taken, the rule, the statement of reasons,
 * the date, whether the decision can be appealed and until when, and the status of any appeal. Read-only here except the appeal itself, which the
 * API limits (one appeal, a deadline, the business's own notices only).
 */
export default async function CommunityNoticesPage() {
  const blocked = await communityHubGate();
  if (blocked) return blocked;
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const [t, notices, format] = await Promise.all([getTranslations('businessCommunity.moderation'), getBusinessNotices(business.id), getFormatter()]);
  const now = Date.now();
  return (
    <OverviewPanel title={t('title')}>
      <p className="text-sm text-neutral-600">{t('description')}</p>
      {notices.state === 'unavailable' || notices.state === 'forbidden' || notices.state === 'closed' ? (
        <WorkspaceState>{t('unavailable')}</WorkspaceState>
      ) : notices.notices.length === 0 ? (
        <p className="mt-3 text-sm text-neutral-600" data-testid="community-notices-empty">{t('empty')}</p>
      ) : (
        <div className="mt-3">
          <NoticeList
            notices={notices.notices}
            now={now}
            dates={Object.fromEntries(notices.notices.map((n) => [n.id, {
              created: format.dateTime(new Date(n.createdAt), { dateStyle: 'medium' }),
              deadline: n.appealDeadlineAt ? format.dateTime(new Date(n.appealDeadlineAt), { dateStyle: 'medium' }) : '',
            }]))}
          />
        </div>
      )}
      <ResponsibilityNotice />
    </OverviewPanel>
  );
}
