import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Badge } from '@/components/ui';
import { getCurrentUser } from '@/lib/platform';
import { isDepartmentId, workspacesFor } from '@/lib/platform-console';
import { consoleControls } from '../../platform-nav';

/** PCC-03: one department's workspaces. Visibility mirrors the existing role checks; each linked workspace still enforces its own server-side access. */
export default async function DepartmentPage({ params }: { params: Promise<{ department: string }> }) {
  const { department } = await params;
  if (!isDepartmentId(department)) notFound();
  const user = await getCurrentUser();
  if (!user?.platformRole) notFound();
  const [tc, tn, ts] = await Promise.all([getTranslations('platform.console'), getTranslations('platform.nav'), getTranslations('common.tentashipCampaign')]);
  const workspaces = workspacesFor(department, user.platformRole, consoleControls());
  const label = (key: string) => (key === 'console:shuffle' ? ts('title') : key.startsWith('console:') ? tc(`workspaces.${key.slice(8)}` as 'workspaces.support') : tn(key as 'directory'));
  return (
    <div className="flex flex-col gap-6" data-testid="department-page" data-department={department}>
      <div>
        <h1 className="text-2xl font-semibold text-neutral-900">{tc(`departments.${department}`)}</h1>
        <p className="text-sm text-neutral-500"><Link href="/platform" className="underline underline-offset-4">{tn('brand')}</Link></p>
      </div>
      {workspaces.length === 0 ? (
        <p className="text-sm text-neutral-600" data-testid="department-empty">{tc('notYet')}</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {workspaces.map((w) => (
            <li key={w.href}>
              <Link href={w.href} className="block rounded-lg border border-neutral-200 p-4 hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600">
                <span className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-neutral-900">{label(w.label)}</span>
                  <Badge variant={w.status === 'available' ? 'success' : 'neutral'}>{tc(`status.${w.status}`)}</Badge>
                </span>
                {w.status === 'limited' ? <span className="mt-1 block text-xs text-neutral-600">{tc('limitedNote')}</span> : null}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
