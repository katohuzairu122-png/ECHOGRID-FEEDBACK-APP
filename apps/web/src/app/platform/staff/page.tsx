import { getFormatter, getTranslations } from 'next-intl/server';
import { ApiError, apiFetch } from '@/lib/api-client';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { Badge, Card, CardContent, CardHeader } from '@/components/ui';

/** PCC-18C: read-only staff directory. Changes are made only through the owner-only, audited API; this page never changes anything. */
interface StaffRow { id: string; fullName: string; email: string | null; role: 'support' | 'billing' | 'admin'; status: string; lastLoginAt: string | null; isOwner: boolean; permissions: string[] }

export default async function StaffAccessPage() {
  const [t, tn, th, to, tc, tw, format] = await Promise.all([
    getTranslations('platform.console.staff'), getTranslations('platform.nav.roleLabels'), getTranslations('platform.home.statusLabels'),
    getTranslations('platform.console.overview'), getTranslations('platform.console.cc'), getTranslations('platform.console.workspaces'), getFormatter(),
  ]);
  let staff: StaffRow[] | null = null;
  try {
    staff = (await apiFetch<{ staff: StaffRow[] }>('/platform/staff', { cache: 'no-store' })).staff;
  } catch (error) {
    rethrowControlFlow(error);
    if (!(error instanceof ApiError)) throw error;
  }
  const statusLabel = (s: string) => (s === 'active' ? th('active') : s === 'suspended' ? th('suspended') : s === 'deactivated' ? t('deactivated') : t('invited'));
  void to;
  return (
    <div className="flex flex-col gap-6" data-testid="staff-access">
      <div>
        <h1 className="text-2xl font-semibold text-neutral-900">{tw('staff')}</h1>
        <p className="text-sm text-neutral-600">{t('note')}</p>
      </div>
      {staff === null ? (
        <p role="status" className="text-sm text-neutral-600" data-testid="staff-unavailable">{tc('unavailable')}</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2" aria-label={tw('staff')}>
          {staff.map((s) => (
            <li key={s.id}>
              <Card data-testid="staff-card">
                <CardHeader><h2 className="text-lg font-semibold text-neutral-900">{s.fullName}</h2></CardHeader>
                <CardContent className="flex flex-col gap-1 text-sm text-neutral-700">
                  <p className="flex flex-wrap gap-2"><Badge variant="brand">{tn(s.role)}</Badge><Badge variant={s.status === 'active' ? 'success' : 'warning'}>{statusLabel(s.status)}</Badge>{s.isOwner ? <Badge variant="brand">{t('owner')}</Badge> : null}</p>
                  <p><span className="text-neutral-600">{t('permissions')}: </span>{s.permissions.length ? <span dir="ltr">{s.permissions.join(', ')}</span> : t('none')}</p>
                  <p><span className="text-neutral-600">{t('lastSignIn')}: </span>{s.lastLoginAt ? format.dateTime(new Date(s.lastLoginAt), { dateStyle: 'medium', timeStyle: 'short' }) : t('never')}</p>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
