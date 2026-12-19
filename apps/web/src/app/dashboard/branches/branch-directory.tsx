'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import type { BranchDto } from '@echo-grid-feedback/shared-types';
import { buttonVariants, Card, CardContent, CardHeader, CardTitle, Input, Label } from '@/components/ui';
import { branchLocation, branchStatusClass } from './branch-location';
import { QrCodeDialog } from './qr-code-dialog';
import { AccessDetails } from './access-details';
import { Button } from '@/components/ui';

const statuses = ['active', 'inactive', 'archived'] as const;
const fieldClass = 'h-10 w-full rounded-md border border-neutral-300 bg-white px-3 text-sm text-neutral-900';

function BranchStatus({ status }: { status: BranchDto['status'] }) {
  const t = useTranslations('branches.workspace');
  return <span className={branchStatusClass(status)}>
    {t(`status.${status}`)}
  </span>;
}

interface AssignmentSummary {
  managers: string[] | null;
  creator: string | null;
  creatorRecorded: boolean;
  people: number | null;
  cashiers: number | null;
}

export function BranchDirectory({ branches, businessName, complete, canManage, canSeeAnalytics, canManageCashiers = false, assignments = {} }: {
  branches: BranchDto[]; businessName: string; complete: boolean; canManage: boolean; canSeeAnalytics: boolean; canManageCashiers?: boolean;
  assignments?: Record<string, AssignmentSummary>;
}) {
  const t = useTranslations('branches.workspace');
  const fmt = useFormatter();
  const locale = useLocale();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [location, setLocation] = useState('');
  const [sort, setSort] = useState('name');
  const countries = [...new Set(branches.flatMap((b) => b.countryCode ? [b.countryCode] : []))].sort();
  const list = useMemo(() => {
    const collator = new Intl.Collator(locale);
    const term = query.trim().toLocaleLowerCase(locale);
    return branches.filter((b) =>
      (!status || b.status === status) && (!location || b.countryCode === location) &&
      (!term || [b.name, b.slug, branchLocation(b)].some((v) => v.toLocaleLowerCase(locale).includes(term))),
    ).sort((a, b) => sort === 'recent' ? b.createdAt.localeCompare(a.createdAt) || collator.compare(a.name, b.name)
      : collator.compare(a.name, b.name) || a.id.localeCompare(b.id));
  }, [branches, locale, location, query, sort, status]);
  const stats = [
    { label: 'total', value: branches.length },
    { label: 'active', value: branches.filter((b) => b.status === 'active').length },
    { label: 'inactive', value: branches.filter((b) => b.status === 'inactive').length },
    { label: 'attention', value: branches.filter((b) => b.status === 'active' && (!b.addressLine1 || !b.city || !b.countryCode)).length },
  ] as const;

  return <>
    {!complete && <p role="status" className="rounded-md border p-3 text-sm">{t('partial')}</p>}
    <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-3 lg:grid-cols-4">
      {stats.map(({ label, value }) => <div key={label} className="min-w-0 rounded-xl border border-neutral-200 bg-white p-4"><dt className="break-words text-sm text-neutral-600">{t(`summary.${label}`)}</dt><dd className="mt-1 break-words text-2xl font-semibold text-neutral-900">{fmt.number(value)}</dd></div>)}
    </dl>
    <p className="text-xs text-neutral-600">{t('attentionHint')}</p>
    {branches.length ? <>
      <div className="grid gap-3 rounded-xl border border-neutral-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1"><Label htmlFor="branch-search">{t('search')}</Label><Input id="branch-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
        <div className="space-y-1"><Label htmlFor="branch-status">{t('statusLabel')}</Label><select id="branch-status" className={fieldClass} value={status} onChange={(e) => setStatus(e.target.value)}><option value="">{t('allStatuses')}</option>{statuses.map((s) => <option key={s} value={s}>{t(`status.${s}`)}</option>)}</select></div>
        <div className="space-y-1"><Label htmlFor="branch-country">{t('country')}</Label><select id="branch-country" className={fieldClass} value={location} onChange={(e) => setLocation(e.target.value)}><option value="">{t('allCountries')}</option>{countries.map((c) => <option key={c}>{c}</option>)}</select></div>
        <div className="space-y-1"><Label htmlFor="branch-sort">{t('sort')}</Label><select id="branch-sort" className={fieldClass} value={sort} onChange={(e) => setSort(e.target.value)}><option value="name">{t('sortName')}</option><option value="recent">{t('sortRecent')}</option></select></div>
      </div>
      <p role="status" className="text-sm text-neutral-600">{t('results', { count: list.length })}</p>
      {list.length === 0 && <p className="rounded-xl border border-dashed p-5 text-sm">{t('noMatches')}</p>}
      <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {list.map((branch) => {
          const href = `/dashboard/branches/${encodeURIComponent(branch.id)}`;
          const assignment = assignments[branch.id];
          const created = new Date(branch.createdAt);
          const updated = new Date(branch.updatedAt);
          const date = (value: Date) => Number.isNaN(value.valueOf()) ? t('notRecorded') : fmt.dateTime(value, { dateStyle: 'medium' });
          return <li key={branch.id}>
            <Card className="h-full overflow-hidden rounded-xl border-neutral-200 shadow-none">
              <CardHeader className="border-b border-neutral-200 bg-brand-50/60">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="break-words text-xs font-medium text-neutral-600"><bdi>{businessName}</bdi></p>
                    <CardTitle className="mt-1 break-words text-lg"><bdi>{branch.name}</bdi></CardTitle>
                  </div>
                  <BranchStatus status={branch.status} />
                </div>
                <p className="break-all font-mono text-xs text-neutral-600"><bdi>/{branch.slug}</bdi></p>
              </CardHeader>
              <CardContent className="flex flex-col gap-4 pt-4">
                <dl className="space-y-2 text-sm">
                  <div><dt className="font-medium text-neutral-800">{t('location')}</dt><dd className="text-neutral-600"><bdi>{branchLocation(branch) || t('notConfigured')}</bdi></dd></div>
                  <div><dt className="font-medium text-neutral-800">{t('timezone')}</dt><dd className="text-neutral-600"><bdi>{branch.timezone}</bdi></dd></div>
                </dl>
                <dl className="grid grid-cols-2 gap-2 border-t pt-3 text-sm">
                  <div className="min-w-0"><dt className="font-medium">{t('managers')}</dt><dd className="break-words text-neutral-600">{!assignment?.managers ? t('unavailable') : assignment.managers.length ? assignment.managers.map((manager, i) => <bdi className="block" key={i}>{manager}</bdi>) : t('notAssigned')}</dd></div>
                  <div className="min-w-0"><dt className="font-medium">{t('creator')}</dt><dd className="break-words text-neutral-600">{assignment?.creator ? <bdi>{assignment.creator}</bdi> : t(!assignment || assignment.creatorRecorded ? 'unavailable' : 'notRecorded')}</dd></div>
                  <div><dt className="font-medium">{t('created')}</dt><dd className="text-neutral-600">{date(created)}</dd></div>
                  <div><dt className="font-medium">{t('updated')}</dt><dd className="text-neutral-600">{date(updated)}</dd></div>
                  {assignment?.people !== null && assignment?.people !== undefined && <div><dt className="font-medium">{t('people')}</dt><dd className="text-neutral-600">{fmt.number(assignment.people)}</dd></div>}
                  {assignment?.cashiers !== null && assignment?.cashiers !== undefined && <div><dt className="font-medium">{t('cashiers')}</dt><dd className="text-neutral-600">{fmt.number(assignment.cashiers)}</dd></div>}
                </dl>
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={href} className={buttonVariants({ variant: 'primary', size: 'sm' })} aria-label={t('manageNamed', { name: branch.name })}>{t('manage')}</Link>
                  <QrCodeDialog branchId={branch.id} branchName={branch.name} businessName={businessName} canRegenerate={canManage} trigger={<Button type="button" variant="outline" size="sm">{t('qr')}</Button>} />
                  {canSeeAnalytics && <Link href={`/dashboard/analytics?branchId=${encodeURIComponent(branch.id)}`} className={buttonVariants({ variant: 'ghost', size: 'sm' })}>{t('analytics')}</Link>}
                </div>
                {canManageCashiers && <AccessDetails branchId={branch.id} />}
              </CardContent>
            </Card>
          </li>;
        })}
      </ul>
    </> : <Card><CardHeader><CardTitle>{t('empty')}</CardTitle><p className="text-sm text-neutral-600">{t('emptyHelp')}</p></CardHeader></Card>}
  </>;
}
