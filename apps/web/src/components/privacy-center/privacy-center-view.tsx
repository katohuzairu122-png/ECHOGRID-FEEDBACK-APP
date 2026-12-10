'use client';

import Link from 'next/link';
import { useActionState, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Label, Textarea } from '@/components/ui';
import {
  cancelRequestAction, fileRequestAction, setPlatformMarketingAction, withdrawBusinessMarketingAction, withdrawDiscoverabilityAction, withdrawLoyaltyAction,
  type PrivacyActionState,
} from '@/lib/actions/privacy-center';
import { PRIVACY_REQUEST_KINDS, formatDay, type HistoryEntry, type PrivacyCenterData } from '@/lib/privacy-center';

const initial: PrivacyActionState = {};
const T = 'loyalty.customer.privacyCenter';

/** Confirmation or failure of the LAST action, announced politely. Shows success only when the API confirmed it (the action returns `ok`). */
function Outcome({ state, okKey }: { state: PrivacyActionState; okKey: string }) {
  const t = useTranslations(T);
  if (state.error) return <p role="alert" className="text-sm text-danger">{t(state.error === 'stale' ? 'optional.stale' : state.error === 'open' ? 'rights.open' : 'optional.failed')}</p>;
  if (state.ok) return <p role="status" className="text-sm text-success">{t(okKey, { ref: state.ref ?? '' })}</p>;
  return null;
}

function Section({ id, title, children, help }: { id: string; title: string; help?: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle id={`${id}-title`} className="text-lg">{title}</CardTitle>
        {help ? <CardDescription>{help}</CardDescription> : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-3" aria-labelledby={`${id}-title`}>{children}</CardContent>
    </Card>
  );
}

function RequiredRow({ entry, label }: { entry: HistoryEntry | null; label: string }) {
  const t = useTranslations(`${T}.required`);
  return (
    <div className="flex flex-col gap-0.5 text-sm">
      <span className="font-medium">{label}</span>
      <span className="text-neutral-600">{entry ? t('recorded', { version: entry.versionNo ?? entry.versionLabel, date: formatDay(entry.decidedAt) }) : t('none')}</span>
    </div>
  );
}

function PlatformMarketing({ data }: { data: PrivacyCenterData['optional']['platformMarketing'] }) {
  const t = useTranslations(`${T}.optional`);
  const [state, action, pending] = useActionState(setPlatformMarketingAction, initial);
  const granted = data.state === 'granted';
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="expected" value={data.state} />
      <input type="hidden" name="desired" value={granted ? 'withdrawn' : 'granted'} />
      <p className="font-medium">{t('platformMarketing')}</p>
      <p className="text-sm text-neutral-600">{t('platformMarketingHelp')}</p>
      <p className="text-sm" data-testid="platform-marketing-state">
        {data.state === 'granted' ? t('granted', { date: formatDay(data.since) }) : data.state === 'withdrawn' ? t('withdrawn', { date: formatDay(data.since) }) : t('none')}
      </p>
      <div><Button type="submit" variant={granted ? 'outline' : 'primary'} disabled={pending}>{granted ? t('withdraw') : t('agree')}</Button></div>
      <Outcome state={state} okKey="optional.saved" />
    </form>
  );
}

function BusinessMarketing({ data }: { data: PrivacyCenterData['communication'] }) {
  const t = useTranslations(`${T}.business`);
  const [state, action, pending] = useActionState(withdrawBusinessMarketingAction, initial);
  if (!data.businessMarketingAvailable) return <p className="text-sm text-neutral-600">{t('off')}</p>;
  if (data.businessMarketing.length === 0) return <p className="text-sm text-neutral-600">{t('empty')}</p>;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-neutral-600">{t('help')}</p>
      <ul className="flex flex-col gap-2">
        {data.businessMarketing.map((m) => (
          <li key={`${m.businessId}:${m.channel}`} className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>{m.name} · {t(`channel.${m.channel}` as 'channel.email')} · {m.state === 'granted' ? t('granted') : t('withdrawn')} ({formatDay(m.since)})</span>
            {m.state === 'granted' ? (
              <form action={action}>
                <input type="hidden" name="businessId" value={m.businessId} /><input type="hidden" name="channel" value={m.channel} />
                <Button type="submit" size="sm" variant="outline" disabled={pending}>{t('withdraw')}</Button>
              </form>
            ) : null}
          </li>
        ))}
      </ul>
      <Outcome state={state} okKey="optional.saved" />
    </div>
  );
}

function Discoverability({ data }: { data: PrivacyCenterData['community'] }) {
  const t = useTranslations(`${T}.community`);
  const [state, action, pending] = useActionState(withdrawDiscoverabilityAction, initial);
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm" data-testid="discoverability-state">{data.discoverable === null ? t('noProfile') : data.discoverable ? t('visible') : t('hidden')}</p>
      {data.discoverable ? (
        <form action={action}><input type="hidden" name="expected" value="true" /><Button type="submit" variant="outline" disabled={pending}>{t('hide')}</Button></form>
      ) : null}
      {state.ok === 'hidden' ? <p role="status" className="text-sm text-success">{t('hiddenSaved')}</p> : <Outcome state={state.ok ? {} : state} okKey="optional.saved" />}
      <Link href="/loyalty/dashboard/community" className="text-sm font-medium text-brand-700 underline">{t('manage')}</Link>
    </div>
  );
}

function LoyaltyRow({ item }: { item: PrivacyCenterData['loyalty'][number] }) {
  const t = useTranslations(`${T}.loyalty`);
  const [state, action, pending] = useActionState(withdrawLoyaltyAction, initial);
  const [confirming, setConfirming] = useState(false);
  const name = item.businessName ?? t('unknownBusiness');
  return (
    <li className="flex flex-col gap-2 text-sm">
      <span className="font-medium">{name}</span>
      {state.ok === 'left' ? <p role="status" className="text-success">{t('left')}</p> : confirming ? (
        <form action={action} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="id" value={item.id} /><input type="hidden" name="confirmed" value="yes" />
          <Button type="submit" variant="danger" size="sm" disabled={pending}>{t('confirm', { business: name })}</Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setConfirming(false)}>{'×'}</Button>
        </form>
      ) : <div><Button type="button" variant="outline" size="sm" onClick={() => setConfirming(true)}>{t('withdraw')}</Button></div>}
      <Outcome state={state.ok ? {} : state} okKey="loyalty.left" />
    </li>
  );
}

function Rights({ requests }: { requests: PrivacyCenterData['requests'] }) {
  const t = useTranslations(`${T}.rights`);
  const [state, action, pending] = useActionState(fileRequestAction, initial);
  const [cancelState, cancelAction, cancelling] = useActionState(cancelRequestAction, initial);
  return (
    <div className="flex flex-col gap-4">
      <form action={action} className="flex flex-col gap-2">
        <Label htmlFor="privacy-kind">{t('title')}</Label>
        <select id="privacy-kind" name="kind" required className="h-10 rounded-md border border-neutral-300 bg-white px-2 text-sm">
          {PRIVACY_REQUEST_KINDS.map((k) => <option key={k} value={k}>{t(k)}</option>)}
        </select>
        <Label htmlFor="privacy-details">{t('details')}</Label>
        <Textarea id="privacy-details" name="details" maxLength={2000} rows={3} />
        <div><Button type="submit" disabled={pending}>{t('send')}</Button></div>
        <Outcome state={state} okKey="rights.received" />
      </form>
      <div className="flex flex-col gap-1 text-sm">
        <Link href="/loyalty/dashboard/profile" className="font-medium text-brand-700 underline">{t('editProfile')}</Link>
        <Link href="/loyalty/dashboard/profile/manage" className="font-medium text-brand-700 underline">{t('deletion')}</Link>
        <span className="text-neutral-600">{t('deletionHelp')}</span>
      </div>
      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">{t('myRequests')}</h3>
        {requests.length === 0 ? <p className="text-sm text-neutral-600">{t('noRequests')}</p> : (
          <ul className="flex flex-col gap-2">
            {requests.map((r) => (
              <li key={r.ref} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>{r.ref} · {t(r.kind as 'access')} · <strong>{t(`state.${r.state}`)}</strong> ({formatDay(r.createdAt)})</span>
                {r.state === 'received' ? (
                  <form action={cancelAction}><input type="hidden" name="ref" value={r.ref} /><Button type="submit" size="sm" variant="outline" disabled={cancelling}>{t('cancel')}</Button></form>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {cancelState.ok === 'cancelled' ? <p role="status" className="text-sm text-success">{t('cancelled')}</p> : <Outcome state={cancelState} okKey="rights.cancelled" />}
      </div>
    </div>
  );
}

function History({ entries }: { entries: HistoryEntry[] }) {
  const t = useTranslations(`${T}.history`);
  if (entries.length === 0) return <p className="text-sm text-neutral-600">{t('empty')}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[32rem] text-start text-sm">
        <thead><tr className="text-neutral-600">
          <th scope="col" className="py-1 pe-2 text-start">{t('purpose')}</th><th scope="col" className="py-1 pe-2 text-start">{t('status')}</th>
          <th scope="col" className="py-1 pe-2 text-start">{t('version')}</th><th scope="col" className="py-1 text-start">{t('date')}</th>
        </tr></thead>
        <tbody>
          {entries.map((e) => (
            <tr key={e.id} className="border-t border-neutral-200 align-top">
              <td className="py-1.5 pe-2">{t(`purposes.${e.purpose}` as 'purposes.marketing', { channel: e.channel ?? '' })}{e.businessName ? ` · ${e.businessName}` : ''}</td>
              <td className="whitespace-nowrap py-1.5 pe-2">{t(e.status)}</td>
              <td className="whitespace-nowrap py-1.5 pe-2">{e.versionNo ?? e.versionLabel}</td>
              <td className="py-1.5">{t('on', { date: formatDay(e.decidedAt) })}{e.endedAt ? `, ${t('ended', { date: formatDay(e.endedAt) })}` : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function PrivacyCenterView({ data, translated }: { data: PrivacyCenterData; translated: boolean }) {
  const t = useTranslations(T);
  return (
    <div className="flex flex-col gap-4" data-testid="privacy-center">
      <header className="flex flex-col gap-1">
        <h2 className="text-xl font-semibold">{t('title')}</h2>
        <p className="text-sm text-neutral-700">{t('intro')}</p>
        {translated ? <p role="note" className="text-xs text-neutral-600">{t('translationNotice')}</p> : null}
      </header>
      <Section id="pc-required" title={t('required.title')} help={t('required.note')}>
        <RequiredRow entry={data.required.terms} label={t('required.terms')} />
        <RequiredRow entry={data.required.privacy} label={t('required.privacy')} />
      </Section>
      <Section id="pc-optional" title={t('optional.title')}><PlatformMarketing data={data.optional.platformMarketing} /></Section>
      <Section id="pc-business" title={t('business.title')}><BusinessMarketing data={data.communication} /></Section>
      <Section id="pc-community" title={t('community.title')} help={t('community.help')}><Discoverability data={data.community} /></Section>
      <Section id="pc-loyalty" title={t('loyalty.title')} help={t('loyalty.help')}>
        {data.loyalty.length === 0 ? <p className="text-sm text-neutral-600">{t('loyalty.empty')}</p> : <ul className="flex flex-col gap-3">{data.loyalty.map((l) => <LoyaltyRow key={l.id} item={l} />)}</ul>}
      </Section>
      <Section id="pc-tracking" title={t('tracking.title')}>
        <p className="text-sm">{t('tracking.body')}</p>
        <Link href="/cookies" className="text-sm font-medium text-brand-700 underline">{t('tracking.policy')}</Link>
      </Section>
      <Section id="pc-rights" title={t('rights.title')} help={t('rights.help')}><Rights requests={data.requests} /></Section>
      <Section id="pc-history" title={t('history.title')}><History entries={data.history} /></Section>
    </div>
  );
}

export function PrivacyCenterUnavailable() {
  const t = useTranslations(T);
  return <p role="status" className="rounded-md border border-neutral-200 p-4 text-sm">{t('unavailable')}</p>;
}
