'use client';

import { useActionState } from 'react';
import { Badge, Button, Input, Label } from '@/components/ui';
import { accessAction, type AccessState } from './actions';

export interface Delegation {
  id: string; grantee: { userId: string; email: string | null; name: string | null }; scopes: string[]; status: string; effectiveStatus: string;
  grantedAt: string; expiresAt: string | null; suspendedAt: string | null; revokedAt: string | null; reasonCode: string | null; auditRef: string;
}
export interface Activity {
  evidence: Array<{ id: string; created_at: string; authority_basis: string | null; screening_outcome: string; handle: string }>;
  audit: Array<{ id: string; created_at: string; action: string; actor_user_id: string | null; entity_id: string | null }>;
}
const SCOPE_LABEL: Record<string, string> = { author: 'Draft authoring', publish_direct: 'Direct publishing', manage_official: 'Publication management', view_audit: 'Publication audit' };
const STATUS_LABEL: Record<string, string> = { active: 'Active', suspended: 'Suspended', revoked: 'Revoked', expired: 'Expired' };
const date = (v: string | null) => (v ? v.slice(0, 10) : '—');

function Row({ d }: { d: Delegation }) {
  const [state, act, pending] = useActionState<AccessState, FormData>(accessAction, {});
  const open = d.effectiveStatus === 'active' || d.effectiveStatus === 'suspended' || d.effectiveStatus === 'expired';
  return (
    <li className="space-y-2 rounded-lg border border-neutral-200 bg-neutral-50 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{d.grantee.name ?? 'Account'}</span>
        <span className="text-sm text-neutral-600">{d.grantee.email ?? ''}</span>
        <Badge>{STATUS_LABEL[d.effectiveStatus] ?? d.effectiveStatus}</Badge>
      </div>
      <p className="text-sm">{d.scopes.map((s) => SCOPE_LABEL[s] ?? s).join(' · ')}</p>
      <p className="text-xs text-neutral-600">Granted {date(d.grantedAt)} · Expires {date(d.expiresAt)}{d.revokedAt ? ` · Revoked ${date(d.revokedAt)}` : ''} · Audit reference {d.auditRef.slice(0, 8)}</p>
      {open && d.status !== 'revoked' && (
        <form action={act} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="id" value={d.id} />
          {d.status === 'suspended'
            ? <Button type="submit" name="operation" value="resume" variant="outline" disabled={pending}>Resume</Button>
            : <Button type="submit" name="operation" value="suspend" variant="outline" disabled={pending}>Suspend</Button>}
          <label className="flex items-center gap-1 text-sm"><input type="checkbox" name="confirm" /> Confirm revocation is final</label>
          <Button type="submit" name="operation" value="revoke" variant="outline" disabled={pending}>Revoke</Button>
        </form>
      )}
      <div role="status" aria-live="polite" className="text-sm">{state.error && <p role="alert">{state.error}</p>}{state.notice && <p>{state.notice}</p>}</div>
    </li>
  );
}

function GrantForm() {
  const [state, act, pending] = useActionState<AccessState, FormData>(accessAction, {});
  return (
    <form action={act} className="space-y-3 rounded-xl border border-neutral-200 bg-neutral-50 p-4" noValidate>
      <h2 className="text-lg font-semibold">Authorize an account</h2>
      <p className="text-sm text-neutral-600">The account must be an active platform staff account. Authority is least-privilege and cannot be passed on. Revocation applies on the next request.</p>
      <div className="space-y-1"><Label htmlFor="acc-email">Account e-mail</Label><Input id="acc-email" name="email" type="email" autoComplete="off" /></div>
      <fieldset className="space-y-1"><legend className="text-sm font-medium">Scope</legend>
        {(['author', 'publish_direct', 'manage_official', 'view_audit'] as const).map((s) => (
          <label key={s} className="flex items-center gap-2 text-sm"><input type="checkbox" name={`scope_${s}`} /> {SCOPE_LABEL[s]}{s === 'publish_direct' ? ' (includes draft authoring)' : ''}</label>
        ))}
      </fieldset>
      <div className="space-y-1"><Label htmlFor="acc-exp">Expires (optional)</Label><Input id="acc-exp" name="expiresAt" type="date" /></div>
      <Button type="submit" name="operation" value="grant" disabled={pending}>{pending ? 'Working…' : 'Authorize'}</Button>
      <div role="status" aria-live="polite" className="text-sm">{state.error && <p role="alert">{state.error}</p>}{state.notice && <p>{state.notice}</p>}</div>
    </form>
  );
}

export function AccessWorkspace({ isOwner, items, activity, unavailable }: { isOwner: boolean; items: Delegation[]; activity: Activity | undefined; unavailable: boolean }) {
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Official Media Access</h1>
      {unavailable && <p role="alert">Access information could not be loaded. Refresh before changing anything.</p>}
      {isOwner && (
        <>
          <GrantForm />
          <section aria-labelledby="deleg-title" className="space-y-2">
            <h2 id="deleg-title" className="text-lg font-semibold">Authorized accounts</h2>
            {items.length === 0 ? <p className="text-sm text-neutral-600">No account holds delegated official publishing authority.</p>
              : <ul className="space-y-2">{items.map((d) => <Row key={d.id} d={d} />)}</ul>}
          </section>
        </>
      )}
      {activity && (
        <section aria-labelledby="activity-title" className="space-y-2">
          <h2 id="activity-title" className="text-lg font-semibold">Recent official publishing activity</h2>
          {activity.evidence.length === 0 && activity.audit.length === 0 ? <p className="text-sm text-neutral-600">No activity recorded.</p> : (
            <ul className="space-y-1 text-sm">
              {activity.evidence.map((e) => <li key={e.id}>{date(e.created_at)} · direct publication ({e.authority_basis ?? 'unknown'}) · {e.screening_outcome} · post {e.handle.slice(0, 6)}…</li>)}
              {activity.audit.map((a) => <li key={a.id}>{date(a.created_at)} · {a.action}</li>)}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
