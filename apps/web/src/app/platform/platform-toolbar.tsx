import { getTranslations } from 'next-intl/server';
import type { CurrentUserDto } from '@echo-grid-feedback/shared-types';
import { ContextTitle } from '@/components/workspace/context-title';
import { DEPARTMENT_IDS, workspacesFor } from '@/lib/platform-console';
import { consoleControls, workspaceLabeller } from './platform-nav';
import { OperationalInboxBadge } from '@/components/workspace/operational-inbox-badge';
import { VerificationAttention } from './verification-attention';

type PlatformRole = NonNullable<CurrentUserDto['platformRole']>;

/**
 * OD-03 contextual header: the current workspace title (derived from the route), then the notification and
 * pending-verification indicators. Language, theme, Business console and sign-out live in the Menu. Presentation
 * only: roles are checked by each workspace.
 */
export async function PlatformToolbar({
  role,
  impersonating,
}: {
  role: PlatformRole;
  impersonating: boolean;
}) {
  const shell = await getTranslations('common.workspace');
  const cc = await getTranslations('platform.console.cc');
  const labelOf = await workspaceLabeller();
  const controls = consoleControls();
  const items = DEPARTMENT_IDS.flatMap((id) =>
    workspacesFor(id, role, controls).map((w) => ({ href: w.href, label: labelOf(w.label) })),
  );
  return (
    <>
      <ContextTitle items={items} fallback={shell('platform')} />
      <div className="flex shrink-0 items-center justify-end gap-1.5">
        {role === 'admin' && !impersonating && (
          <>
            <OperationalInboxBadge scope="platform" compact />
            <VerificationAttention
              label={cc('verifications')}
              unavailableLabel={cc('unavailable')}
              compact
            />
          </>
        )}
      </div>
    </>
  );
}
