import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ApiError, apiFetch } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { LEGAL_ADMIN_PATH, canAdministerLegal } from '@/lib/legal/legal-admin';

/** MASTER-03D: read-only comparison of two versions of the same document and language. The material-change suggestion is advisory; the approver decides. */
type Compare = {
  from: { id: string; versionNo: number; status: string; contentDigest: string }; to: { id: string; versionNo: number; status: string; contentDigest: string };
  titleChanged: boolean; counts: { added: number; removed: number; unchanged: number }; materialChange: { advisory: true; suggestion: string };
  lines: { type: 'same' | 'added' | 'removed'; text: string }[];
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MARK = { added: '+ ', removed: '− ', same: '  ' } as const;

export default async function LegalComparePage({ searchParams }: Readonly<{ searchParams: Promise<{ from?: string; to?: string }> }>) {
  if (!canAdministerLegal(await getCurrentUser())) notFound();
  const { from, to } = await searchParams;
  if (!from || !to || !UUID.test(from) || !UUID.test(to)) notFound();
  let result: Compare | undefined; let problem: string | undefined;
  try {
    result = await apiFetch<Compare>(`/platform/legal/compare?from=${from}&to=${to}`, { cache: 'no-store' });
  } catch (error) {
    rethrowControlFlow(error);
    if (error instanceof ApiError && [401, 403, 404].includes(error.status)) notFound();
    problem = error instanceof ApiError && error.status === 422 ? error.message : 'The comparison could not be loaded.';
  }
  return (
    <div className="space-y-4">
      <p><Link href={`${LEGAL_ADMIN_PATH}/localization`} className="text-sm underline">Back to legal localization</Link></p>
      <h1 className="text-2xl font-semibold">Version comparison</h1>
      {result === undefined ? <p role="alert">{problem}</p> : (
        <>
          <p className="text-sm">v{result.from.versionNo} ({result.from.status}) → v{result.to.versionNo} ({result.to.status}). Added {result.counts.added}, removed {result.counts.removed}, unchanged {result.counts.unchanged}.{result.titleChanged ? ' The title changed.' : ''}</p>
          <p className="text-sm" role="note">Material-change suggestion (advisory only; the approver decides): {result.materialChange.suggestion.replaceAll('_', ' ')}.</p>
          <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-md border border-neutral-300 p-3 text-xs" dir="auto">
            {result.lines.map((l, i) => <span key={i} className={l.type === 'added' ? 'block bg-emerald-50' : l.type === 'removed' ? 'block bg-red-50' : 'block'}>{MARK[l.type]}{l.text}</span>)}
          </pre>
        </>
      )}
    </div>
  );
}
