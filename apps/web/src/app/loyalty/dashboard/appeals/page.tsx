import { getFormatter, getTranslations } from 'next-intl/server';
import { customerApiFetch } from '@/lib/customer-api-client';
import { ApiError } from '@/lib/api-client';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';
import { AppealForm } from './appeal-form';

export const dynamic = 'force-dynamic';

type Row = { sanctionId: string; action: 'warning' | 'limit' | 'suspend' | 'ban'; reason: string; createdAt: string; appealId: string | null; appealStatus: 'submitted' | 'upheld' | 'overturned' | null; appealReviewedAt: string | null; appealReviewReason: string | null };
const PATH = '/loyalty/dashboard/appeals';

/** MASTER-02c: the signed-in customer's own account decisions and appeals. A customer can only ever see and appeal their own; shown only while appeals are enabled. */
export default async function CustomerAppealsPage() {
  const [t, format] = await Promise.all([getTranslations('loyalty.customer.appeals'), getFormatter()]);
  let rows: Row[] | null;
  try {
    rows = await customerApiFetch<Row[]>('/customer-sanction-appeals', { cache: 'no-store' }, PATH);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) rows = null;
    else throw err;
  }
  return (
    <section className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-semibold text-neutral-900">{t('title')}</h1>
        <p className="text-sm text-neutral-500">{t('intro')}</p>
      </div>
      {rows === null ? (
        <p role="status" className="text-sm text-neutral-600" data-testid="appeals-disabled">{t('disabled')}</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-neutral-600" data-testid="appeals-empty">{t('empty')}</p>
      ) : (
        <ul className="flex flex-col gap-4" data-testid="appeals-list">
          {rows.map((r) => (
            <li key={r.sanctionId}>
              <Card>
                <CardHeader>
                  <CardTitle className="flex flex-wrap items-center gap-3">
                    {t(`action.${r.action}`)}
                    {r.appealStatus && <Badge variant={r.appealStatus === 'submitted' ? 'warning' : 'success'}>{t(`status.${r.appealStatus}`)}</Badge>}
                  </CardTitle>
                  <CardDescription>{format.dateTime(new Date(r.createdAt), { dateStyle: 'medium' })}</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-3 text-sm">
                  <p className="text-neutral-700">{r.reason}</p>
                  {r.appealStatus === null ? (
                    <AppealForm sanctionId={r.sanctionId} />
                  ) : r.appealReviewReason ? (
                    <div className="text-neutral-700"><p className="text-xs font-medium text-neutral-500">{t('decisionNote')}</p><p className="whitespace-pre-wrap">{r.appealReviewReason}</p></div>
                  ) : (
                    <p className="text-neutral-600">{t('pending')}</p>
                  )}
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
