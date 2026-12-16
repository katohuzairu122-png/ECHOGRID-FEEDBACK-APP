import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { B2B_AUDIT_TIMESTAMP } from '@/app/platform/business-network/audit-timestamp';
import { apiFetch } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import {
  activateB2bTermsAction,
  createB2bTermsDraftAction,
  reviewB2bTermsAction,
  submitB2bTermsAction,
} from '@/lib/actions/b2b-terms';
import { termsStage, type TermsVersionRow } from './terms-stage';

/**
 * B2B-ACTIVATION-01 (01B/01I): the participation terms workspace over the existing lifecycle API.
 * Draft -> submitted -> independent review (approve or reject) -> separate, digest-confirmed activation.
 * Approval never activates; activation is listed only while the Owner has turned the activation control on.
 */
export default async function B2bTermsWorkspacePage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string | string[]; updated?: string | string[] }>;
}) {
  const user = await getCurrentUser();
  if (!user || user.platformRole !== 'admin' || user.impersonatedBy !== null) notFound();
  const params = await searchParams;
  const [t, format] = await Promise.all([getTranslations('b2b.termsConsole'), getFormatter()]);
  let versions: TermsVersionRow[] | null = null;
  let controls: { activationEnabled: boolean } | null = null;
  try {
    [versions, controls] = await Promise.all([
      apiFetch<TermsVersionRow[]>('/platform/b2b/terms'),
      apiFetch<{ activationEnabled: boolean }>('/platform/b2b/terms/controls'),
    ]);
  } catch {
    versions = null;
  }
  const error = typeof params.error === 'string' && /^[A-Z0-9_]{3,80}$/.test(params.error) ? params.error : null;
  const active = versions?.find((row) => row.state === 'active') ?? null;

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
      {versions === null ? (
        <div role="alert" className="rounded border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:bg-amber-950 dark:text-amber-100">
          <p>{t('loadFailed')}</p>
          <a href="/platform/business-network/terms" className="mt-2 inline-block underline">{t('retry')}</a>
        </div>
      ) : (
        <>
          <section aria-labelledby="terms-status" className="rounded-xl border p-4">
            <h2 id="terms-status" className="font-semibold">{t('statusHeading')}</h2>
            <p className="mt-2">
              {active ? t('activeVersion', { version: active.version }) : t('noActiveVersion')}
            </p>
            <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-300">
              {controls?.activationEnabled ? t('activationOn') : t('activationOff')}
            </p>
          </section>
          {versions.length === 0 ? (
            <p className="rounded border p-3">{t('empty')}</p>
          ) : (
            <ul className="grid gap-4">
              {versions
                .slice()
                .reverse()
                .map((row) => {
                  const stage = termsStage(row);
                  const authoredByMe = row.authoredByUserId === user.id;
                  return (
                    <li key={row.id} className="grid gap-3 rounded-xl border p-4">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <h3 className="font-semibold"><bdi>{row.version}</bdi></h3>
                        <span className="rounded border px-2 py-1 text-sm">{t(`stage.${stage}`)}</span>
                      </div>
                      <dl className="grid gap-1 text-sm sm:grid-cols-2">
                        <div>
                          <dt className="inline text-neutral-500">{t('digest')}: </dt>
                          <dd className="inline break-all font-mono text-xs"><bdi dir="ltr">{row.termsDigest}</bdi></dd>
                        </div>
                        <div>
                          <dt className="inline text-neutral-500">{t('author')}: </dt>
                          <dd className="inline">{authoredByMe ? t('authorYou') : t('authorOther')}</dd>
                        </div>
                        <div>
                          <dt className="inline text-neutral-500">{t('created')}: </dt>
                          <dd className="inline"><time dateTime={row.createdAt}>{format.dateTime(new Date(row.createdAt), B2B_AUDIT_TIMESTAMP)}</time></dd>
                        </div>
                        {row.effectiveAt && (
                          <div>
                            <dt className="inline text-neutral-500">{t('effective')}: </dt>
                            <dd className="inline"><time dateTime={row.effectiveAt}>{format.dateTime(new Date(row.effectiveAt), B2B_AUDIT_TIMESTAMP)}</time></dd>
                          </div>
                        )}
                      </dl>
                      {row.events.length > 0 && (
                        <ol className="grid gap-1 text-sm" aria-label={t('history')}>
                          {row.events.map((event) => (
                            <li key={event.id}>
                              <time dateTime={event.createdAt}>{format.dateTime(new Date(event.createdAt), B2B_AUDIT_TIMESTAMP)}</time>
                              {' · '}
                              {t(`event.${event.eventType}`)}
                              {event.reason ? <>: <bdi>{event.reason}</bdi></> : null}
                            </li>
                          ))}
                        </ol>
                      )}
                      <details>
                        <summary className="cursor-pointer text-sm underline">{t('showText')}</summary>
                        <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap rounded bg-neutral-50 p-3 font-sans text-sm dark:bg-neutral-900">{row.termsText ?? ''}</pre>
                      </details>
                      {stage === 'draft' && (
                        <form action={submitB2bTermsAction.bind(null, row.version)}>
                          <button className="rounded border px-3 py-2 text-sm">{t('submit')}</button>
                        </form>
                      )}
                      {stage === 'submitted' && (authoredByMe ? (
                        <p className="text-sm">{t('independentReviewNeeded')}</p>
                      ) : (
                        <div className="grid gap-3 sm:grid-cols-2">
                          {(['approved', 'rejected'] as const).map((decision) => (
                            <form key={decision} action={reviewB2bTermsAction.bind(null, row.version, decision)} className="grid gap-2">
                              <label htmlFor={`reason-${row.id}-${decision}`} className="text-sm">{t('reviewReason')}</label>
                              <textarea id={`reason-${row.id}-${decision}`} name="reason" required maxLength={500} className="min-h-16 rounded border p-2" />
                              <button className="w-fit rounded border px-3 py-2 text-sm">{t(decision === 'approved' ? 'approve' : 'reject')}</button>
                            </form>
                          ))}
                        </div>
                      ))}
                      {stage === 'approved' && (controls?.activationEnabled ? (
                        <form
                          action={activateB2bTermsAction.bind(null, row.version, row.termsDigest, active?.version ?? null)}
                          className="grid gap-2 rounded-lg border p-3"
                        >
                          <label className="flex items-start gap-2 text-sm">
                            <input type="checkbox" name="confirmDigest" value={row.termsDigest} required className="mt-1" />
                            <span>
                              {active
                                ? t('confirmActivationSupersedes', { version: row.version, previous: active.version })
                                : t('confirmActivation', { version: row.version })}
                            </span>
                          </label>
                          <label htmlFor={`activate-${row.id}`} className="text-sm">{t('activationReason')}</label>
                          <textarea id={`activate-${row.id}`} name="reason" required maxLength={500} className="min-h-16 rounded border p-2" />
                          <button className="w-fit rounded bg-slate-900 px-3 py-2 text-sm text-white">{t('activate')}</button>
                        </form>
                      ) : (
                        <p className="text-sm">{t('approvedAwaitingActivation')}</p>
                      ))}
                    </li>
                  );
                })}
            </ul>
          )}
          <section aria-labelledby="new-draft" className="rounded-xl border p-4">
            <h2 id="new-draft" className="font-semibold">{t('newDraft')}</h2>
            <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-300">{t('newDraftHint')}</p>
            <form action={createB2bTermsDraftAction} className="mt-3 grid gap-3">
              <label className="grid gap-1 text-sm">
                {t('versionLabel')}
                <input name="version" required maxLength={64} pattern="[A-Za-z0-9._-]+" className="rounded border px-3 py-2" />
              </label>
              <label className="grid gap-1 text-sm">
                {t('textLabel')}
                <textarea name="termsText" required maxLength={100000} className="min-h-64 rounded border p-2 font-mono text-sm" />
              </label>
              <button className="w-fit rounded border px-3 py-2">{t('createDraft')}</button>
            </form>
          </section>
        </>
      )}
    </main>
  );
}
