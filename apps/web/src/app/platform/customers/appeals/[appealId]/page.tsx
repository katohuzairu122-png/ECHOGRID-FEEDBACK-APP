import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { apiFetch, ApiError } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import { shortRef } from '@/lib/account-reports';
import { AppealDecisionForm } from './decision-form';
import { AppealReplyForm } from './reply-form';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';

export const dynamic = 'force-dynamic';
type Detail = { id: string; customerId: string; statement: string; status: 'submitted' | 'upheld' | 'overturned'; submittedAt: string; reviewedAt: string | null; reviewReason: string | null; liftApplied: boolean; messages?: { id: string; author: 'customer' | 'staff'; body: string; createdAt: string }[]; sanctionAction: 'warning' | 'limit' | 'suspend' | 'ban'; sanctionReason: string; sanctionCreatedAt: string };

/** MASTER-02c: one appeal with the sanction it challenges, its resolution history and (while submitted) the decision form. Administrators only. */
export default async function SanctionAppealDetailPage({ params }: { params: Promise<{ appealId: string }> }) {
  const { appealId } = await params;
  const user = await getCurrentUser();
  if (user?.platformRole !== 'admin') notFound();
  const [t, format] = await Promise.all([getTranslations('platform.customers.appeals'), getFormatter()]);
  let a: Detail;
  try { a = await apiFetch<Detail>(`/platform/customers/appeals/${appealId}`, { cache: 'no-store' }); }
  catch (err) { if (err instanceof ApiError && [400, 404].includes(err.status)) notFound(); throw err; }
  const when = (iso: string) => format.dateTime(new Date(iso), { dateStyle: 'medium', timeStyle: 'short' });
  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/platform/customers/appeals" className="text-sm text-brand-700 underline underline-offset-4">{t('backToQueue')}</Link>
        <h1 className="mt-2 text-2xl font-semibold text-neutral-900">{t('detailTitle')}</h1>
        <p className="text-sm text-neutral-500">{t('privacyNote')}</p>
      </div>
      <Card data-testid="appeal-detail">
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-3">
            {t(`action.${a.sanctionAction}`)}
            <Badge variant={a.status === 'submitted' ? 'warning' : 'success'}>{t(`status.${a.status}`)}</Badge>
          </CardTitle>
          <CardDescription>{t('sanctionDate', { date: when(a.sanctionCreatedAt) })} · <Link className="underline" href={`/platform/customers/${a.customerId}`}>{t('customerRef', { ref: shortRef(a.customerId) })}</Link></CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm">
          <div>
            <p className="text-xs font-medium text-neutral-500">{t('sanctionReason')}</p>
            <p className="whitespace-pre-wrap text-neutral-900">{a.sanctionReason}</p>
          </div>
          <div>
            <p className="text-xs font-medium text-neutral-500">{t('customerStatement', { date: when(a.submittedAt) })}</p>
            <p className="whitespace-pre-wrap text-neutral-900">{a.statement}</p>
          </div>
        </CardContent>
      </Card>
      <Card data-testid="appeal-resolution">
        <CardHeader><CardTitle>{t('resolutionTitle')}</CardTitle></CardHeader>
        <CardContent className="text-sm">
          {a.status === 'submitted' ? (
            <>
              <p className="mb-3 text-neutral-600">{t('resolutionOpen')}</p>
              <AppealDecisionForm appealId={a.id} />
            </>
          ) : (
            <div className="flex flex-col gap-1">
              <p className="font-medium text-neutral-900">{t(`status.${a.status}`)}{a.reviewedAt ? ` · ${when(a.reviewedAt)}` : ''}</p>
              {a.reviewReason && <p className="whitespace-pre-wrap text-neutral-700">{a.reviewReason}</p>}
              <p className="text-xs text-neutral-500">{a.liftApplied ? t('liftApplied') : t('noLift')}</p>
            </div>
          )}
        </CardContent>
      </Card>
      <Card data-testid="appeal-messages">
        <CardHeader><CardTitle>{t('messages.heading')}</CardTitle></CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          {(a.messages ?? []).length === 0 && <p className="text-neutral-600">{t('messages.none')}</p>}
          <ul className="flex flex-col gap-2">
            {(a.messages ?? []).map((msg) => (
              <li key={msg.id}>
                <p className="text-xs font-medium text-neutral-500">{t(msg.author === 'customer' ? 'messages.customer' : 'messages.reviewer')} · {when(msg.createdAt)}</p>
                <p className="whitespace-pre-wrap text-neutral-900">{msg.body}</p>
              </li>
            ))}
          </ul>
          <AppealReplyForm appealId={a.id} />
        </CardContent>
      </Card>
    </div>
  );
}
