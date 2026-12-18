'use client';

import { useActionState } from 'react';
import { Button } from '@/components/ui';
import { decideTranslationReportAction, reportTranslationErrorAction, type TranslationActionResult } from './actions';

const control = 'mt-1 w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600';
const labelCls = 'block text-sm font-medium text-neutral-800';

function Status({ state }: Readonly<{ state: TranslationActionResult }>) {
  if (state.error) return <p role="alert" className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900">{state.error}</p>;
  if (state.notice) return <p role="status" className="rounded-md border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">{state.notice}</p>;
  return null;
}

export function TranslationReportForm({ slugs, locales, defaultLocale }: Readonly<{ slugs: readonly { slug: string; title: string }[]; locales: readonly string[]; defaultLocale: string }>) {
  const [state, action, pending] = useActionState(reportTranslationErrorAction, {});
  return (
    <form action={action} className="space-y-3" aria-label="Report a translation error">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className={labelCls}>Document
          <select name="slug" required className={control}>{slugs.map((s) => <option key={s.slug} value={s.slug}>{s.title}</option>)}</select>
        </label>
        <label className={labelCls}>Language
          <select name="locale" required defaultValue={defaultLocale} className={control}>{locales.map((l) => <option key={l} value={l}>{l}</option>)}</select>
        </label>
        <label className={labelCls}>Section number (optional)
          <input name="sectionNo" inputMode="numeric" pattern="[0-9]*" maxLength={2} className={control} />
        </label>
      </div>
      <label className={labelCls}>What is wrong
        <textarea name="issue" required minLength={5} maxLength={1000} rows={3} className={control} />
      </label>
      <label className={labelCls}>Suggested wording (optional)
        <textarea name="suggestedText" maxLength={1000} rows={2} className={control} />
      </label>
      <Status state={state} />
      <Button type="submit" disabled={pending}>{pending ? 'Sending…' : 'Report translation error'}</Button>
    </form>
  );
}

export function DecideReportForm({ id, status }: Readonly<{ id: string; status: string }>) {
  const [state, action, pending] = useActionState(decideTranslationReportAction, {});
  const options = status === 'open' ? ['accepted', 'rejected'] : status === 'accepted' ? ['resolved'] : [];
  if (options.length === 0) return null;
  return (
    <form action={action} className="mt-2 flex flex-wrap items-end gap-2" aria-label="Decide report">
      <input type="hidden" name="id" value={id} />
      <label className="text-xs font-medium">Decision
        <select name="to" className={control}>{options.map((o) => <option key={o} value={o}>{o}</option>)}</select>
      </label>
      <label className="grow text-xs font-medium">Note
        <input name="note" required maxLength={500} className={control} />
      </label>
      <Button type="submit" disabled={pending}>{pending ? 'Saving…' : 'Record decision'}</Button>
      <Status state={state} />
    </form>
  );
}
