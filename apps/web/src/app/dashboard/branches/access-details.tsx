'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Badge, Button, Input, Label } from '@/components/ui';
import {
  branchAccessReauthAction, branchSetCashierPasswordAction, loadBranchAccessAction, type BranchAccessData,
} from '@/lib/actions/branch-access';

const KNOWN = new Set(['CASHIER_PASSWORD_INVALID', 'CASHIER_ACCOUNT_STATE_CONFLICT', 'CASHIER_ACCOUNT_NOT_FOUND', 'INVALID_CREDENTIALS', 'PERMISSION_DENIED']);

function Secret({ label, value }: { label: string; value: string }) {
  const t = useTranslations('branches.workspace.access');
  const [shown, setShown] = useState(false);
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setCopied(false); }
  };
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="access-secret">
      <span className="text-sm font-medium text-neutral-800">{label}</span>
      <code dir="ltr" className="rounded bg-neutral-100 px-2 py-1 text-sm" data-shown={shown} aria-label={label}>{shown ? value : '••••••••'}</code>
      <Button type="button" variant="outline" size="sm" aria-pressed={shown} onClick={() => setShown((v) => !v)}>{shown ? t('hide') : t('show')}</Button>
      <Button type="button" variant="outline" size="sm" onClick={copy}>{copied ? t('copied') : t('copy')}</Button>
    </div>
  );
}

function SetPassword({ accountId, name, onDone }: { accountId: string; name: string; onDone: () => void }) {
  const t = useTranslations('branches.workspace.access');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [password, setPassword] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  const [error, setError] = useState<string | undefined>();
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setState('busy'); setError(undefined);
    const reauth = await branchAccessReauthAction(ownerPassword);
    setOwnerPassword('');
    if (reauth.status !== 'ok') { setError(reauth.error); setState('error'); return; }
    const res = await branchSetCashierPasswordAction(accountId, password);
    setPassword('');
    if (res.status === 'ok') { setState('done'); return; }
    setError(res.error); setState('error');
  };
  if (state === 'done') {
    return <p role="status" className="text-sm text-green-800">{t('passwordChanged', { name })} <button type="button" className="underline" onClick={onDone}>{t('close')}</button></p>;
  }
  return (
    <form onSubmit={submit} className="space-y-2 rounded-md border border-neutral-200 p-3" aria-label={t('setPasswordFor', { name })}>
      <div className="space-y-1">
        <Label htmlFor={`own-${accountId}`}>{t('ownerPassword')}</Label>
        <Input id={`own-${accountId}`} type="password" autoComplete="current-password" value={ownerPassword} onChange={(e) => setOwnerPassword(e.target.value)} required />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`new-${accountId}`}>{t('newPassword')}</Label>
        <Input id={`new-${accountId}`} type="password" autoComplete="new-password" minLength={8} maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} required />
        <p className="text-xs text-neutral-600">{t('passwordHint')}</p>
      </div>
      <div role="status" aria-live="polite" className="text-sm text-red-700">{state === 'error' && (error && KNOWN.has(error) ? t(`errors.${error}`) : t('errors.generic'))}</div>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={state === 'busy'}>{t('save')}</Button>
        <Button type="button" variant="ghost" size="sm" onClick={onDone}>{t('cancel')}</Button>
      </div>
    </form>
  );
}

/**
 * BRANCH-PRO-03. Persistent Access Details for one branch. Nothing sensitive is rendered or fetched until the owner opens the section; values are
 * masked until Show. Setting a new password re-asks the owner's own password (5-minute proof) and never deletes or reassigns the cashier.
 * Rendered only for people holding `cashier:manage`; the API enforces it again on every call.
 */
export function AccessDetails({ branchId }: { branchId: string }) {
  const t = useTranslations('branches.workspace.access');
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<BranchAccessData | null>(null);
  const [problem, setProblem] = useState<'forbidden' | 'failed' | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const toggle = async () => {
    const next = !open; setOpen(next);
    if (next && !data) {
      const res = await loadBranchAccessAction(branchId);
      if (res.ok) { setData(res.data); setProblem(null); } else setProblem(res.reason);
    }
  };
  const panelId = `access-${branchId}`;
  return (
    <section className="border-t pt-3" data-testid="access-details">
      <Button type="button" variant="outline" size="sm" aria-expanded={open} aria-controls={panelId} onClick={toggle}>{t('title')}</Button>
      {open && (
        <div id={panelId} className="mt-3 space-y-3 text-sm">
          {problem && <p role="alert" className="text-red-700">{problem === 'forbidden' ? t('forbidden') : t('loadFailed')}</p>}
          {!problem && !data && <p role="status">{t('loading')}</p>}
          {data && <>
            <p className="text-neutral-600">{t('intro')}</p>
            {data.cashierCode ? <Secret label={t('businessCode')} value={data.cashierCode} /> : <p>{t('noCode')}</p>}
            <h3 className="font-medium text-neutral-900">{t('cashiers')}</h3>
            {data.cashiers.length === 0 && <p className="text-neutral-600">{t('noCashiers')}</p>}
            <ul className="space-y-3">
              {data.cashiers.map((c) => (
                <li key={c.id} className="space-y-2 rounded-md border border-neutral-200 p-3" data-testid="access-cashier">
                  <div className="flex flex-wrap items-center gap-2"><bdi className="font-medium">{c.displayName}</bdi>{c.status !== 'active' && <Badge variant="neutral">{t(`status.${c.status}`)}</Badge>}</div>
                  <Secret label={t('username')} value={c.username} />
                  {c.status === 'active' && (editing === c.id
                    ? <SetPassword accountId={c.id} name={c.displayName} onDone={() => setEditing(null)} />
                    : <Button type="button" variant="outline" size="sm" onClick={() => setEditing(c.id)}>{t('setPassword')}</Button>)}
                </li>
              ))}
            </ul>
            <p className="text-xs text-neutral-600">{t('noRecovery')}</p>
          </>}
        </div>
      )}
    </section>
  );
}
