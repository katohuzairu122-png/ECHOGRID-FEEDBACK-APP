import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { B2B_AUDIT_TIMESTAMP } from '@/app/platform/business-network/audit-timestamp';
import { apiFetch } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import { enrollB2bBusinessAction } from '@/lib/actions/b2b-terms';

type PendingEnrollment = {
  acceptanceRef: string;
  businessId: string;
  businessName: string;
  consentingUserId: string;
  termsVersion: string;
  acceptedAt: string;
  expiresAt: string;
  verification: string;
};

/**
 * B2B-ACTIVATION-01 (01D/01I): businesses that accepted the active participation terms and are waiting for platform
 * enrollment (Owner decision S9-D1: platform enrollment plus the business's explicit acceptance). Enrollment is offered
 * only to a verified business; the API re-checks verification, the receipt's freshness and the consenting user's authority.
 */
export default async function B2bEnrollmentQueuePage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string | string[]; updated?: string | string[] }>;
}) {
  const user = await getCurrentUser();
  if (!user || user.platformRole !== 'admin' || user.impersonatedBy !== null) notFound();
  const params = await searchParams;
  const [t, format] = await Promise.all([getTranslations('b2b.enrollmentQueue'), getFormatter()]);
  let rows: PendingEnrollment[] | null;
  try {
    rows = await apiFetch<PendingEnrollment[]>('/platform/b2b/enrollments/pending');
  } catch {
    rows = null;
  }
  const error = typeof params.error === 'string' && /^[A-Z0-9_]{3,80}$/.test(params.error) ? params.error : null;
  return (
    <main className="flex flex-col gap-5 p-4 md:p-8">
      <nav aria-label={t('breadcrumb')}>
        <Link href="/platform/business-network" className="underline">{t('back')}</Link>
      </nav>
      <header>
        <h1 className="text-2xl font-semibold">{t('title')}</h1>
        <p className="mt-2 max-w-3xl text-sm text-neutral-600 dark:text-neutral-300">{t('description')}</p>
      </header>
      {error && (
        <p role="alert" className="rounded border border-red-300 bg-red-50 p-3 text-red-900 dark:bg-red-950 dark:text-red-100">
          {t('failed')} <code className="text-xs">{error}</code>
        </p>
      )}
      {params.updated === '1' && <p role="status" className="rounded border p-3">{t('updated')}</p>}
      {rows === null ? (
        <div role="alert" className="rounded border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:bg-amber-950 dark:text-amber-100">
          <p>{t('loadFailed')}</p>
          <a href="/platform/business-network/enrollments" className="mt-2 inline-block underline">{t('retry')}</a>
        </div>
      ) : rows.length === 0 ? (
        <p className="rounded border p-3">{t('empty')}</p>
      ) : (
        <ul className="divide-y rounded-xl border">
          {rows.map((row) => (
            <li key={row.acceptanceRef} className="grid gap-3 p-4 md:grid-cols-[1fr_auto]">
              <div>
                <h2 className="font-semibold"><bdi>{row.businessName}</bdi></h2>
                <dl className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
                  <div><dt className="inline text-neutral-500">{t('termsVersion')}: </dt><dd className="inline"><bdi>{row.termsVersion}</bdi></dd></div>
                  <div><dt className="inline text-neutral-500">{t('verification')}: </dt><dd className="inline">{t(`verificationState.${row.verification}`)}</dd></div>
                  <div><dt className="inline text-neutral-500">{t('acceptedAt')}: </dt><dd className="inline"><time dateTime={row.acceptedAt}>{format.dateTime(new Date(row.acceptedAt), B2B_AUDIT_TIMESTAMP)}</time></dd></div>
                  <div><dt className="inline text-neutral-500">{t('expiresAt')}: </dt><dd className="inline"><time dateTime={row.expiresAt}>{format.dateTime(new Date(row.expiresAt), B2B_AUDIT_TIMESTAMP)}</time></dd></div>
                </dl>
              </div>
              {row.verification === 'verified' ? (
                <form action={enrollB2bBusinessAction.bind(null, row.businessId, row.termsVersion, row.acceptanceRef, row.consentingUserId)}>
                  <button className="rounded bg-slate-900 px-3 py-2 text-sm text-white">{t('enroll')}</button>
                </form>
              ) : (
                <p className="max-w-xs text-sm">
                  {t('verificationFirst')}{' '}
                  <Link href="/platform/business-verifications" className="underline">{t('openVerification')}</Link>
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
