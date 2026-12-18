'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import {
  loadAppealMessagesAction, loadAppealStatusAction, requestAppealCodeAction, sendAppealMessageAction, signOutAppealAccessAction, submitAppealAction, verifyAppealCodeAction,
  type AppealAccessErrorCode, type AppealMessage, type AppealSanction,
} from '@/lib/actions/appeal-access';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label, Textarea } from '@/components/ui';

type Phase = 'phone' | 'code' | 'open' | 'signedOut';

/**
 * MASTER-03E. The only thing a suspended or banned customer can do: verify the phone, see the decisions on the account, submit an appeal, write to the
 * reviewer about it, and sign out. The appeal credential lives in component state only (never storage, URL or cookie) and expires after 30 minutes.
 */
export function AppealAccess() {
  const t = useTranslations('auth.appealAccess');
  const [phase, setPhase] = useState<Phase>('phone');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [token, setToken] = useState('');
  const [status, setStatus] = useState<'suspended' | 'banned'>('banned');
  const [sanctions, setSanctions] = useState<AppealSanction[]>([]);
  const [error, setError] = useState<AppealAccessErrorCode | null>(null);
  const [notice, setNotice] = useState<'codeSent' | 'appealSent' | null>(null);
  const [pending, start] = useTransition();
  const fail = (c: AppealAccessErrorCode) => { setError(c); setNotice(null); };
  const refresh = async (tk: string) => { const r = await loadAppealStatusAction(tk); if (r.ok) { setStatus(r.data.status); setSanctions(r.data.sanctions); } else fail(r.code); };

  const sendCode = () => start(async () => { setError(null); const r = await requestAppealCodeAction(phone.trim()); if (r.ok) { setPhase('code'); setNotice('codeSent'); } else fail(r.code); });
  const verify = () => start(async () => {
    setError(null);
    const r = await verifyAppealCodeAction(phone.trim(), code.trim());
    if (!r.ok) return fail(r.code);
    setToken(r.data.accessToken); setStatus(r.data.status); setCode(''); setPhase('open'); setNotice(null);
    await refresh(r.data.accessToken);
  });
  const signOut = () => start(async () => { await signOutAppealAccessAction(token); setToken(''); setSanctions([]); setPhone(''); setPhase('signedOut'); setError(null); setNotice(null); });

  return (
    <Card className="w-full max-w-2xl" data-testid="appeal-access">
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <CardDescription>{phase === 'open' ? t('limitedNotice') : t('intro')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {error && <p role="alert" className="text-sm text-danger">{t(`error.${error}`)}</p>}
        {notice === 'codeSent' && <p role="status" className="text-sm text-neutral-700">{t('codeSent')}</p>}
        {phase === 'signedOut' && <p role="status" className="text-sm text-neutral-700">{t('signedOut')}</p>}
        {(phase === 'phone' || phase === 'signedOut') && (
          <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); sendCode(); }}>
            <Label htmlFor="appeal-phone">{t('phoneLabel')}</Label>
            <Input id="appeal-phone" type="tel" inputMode="tel" autoComplete="tel" dir="ltr" placeholder="+256700000000" value={phone} onChange={(e) => setPhone(e.target.value)} required />
            <Button type="submit" disabled={pending} className="self-start">{t('sendCode')}</Button>
          </form>
        )}
        {phase === 'code' && (
          <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); verify(); }}>
            <Label htmlFor="appeal-code">{t('codeLabel')}</Label>
            <Input id="appeal-code" inputMode="numeric" autoComplete="one-time-code" dir="ltr" value={code} onChange={(e) => setCode(e.target.value)} required />
            <Button type="submit" disabled={pending} className="self-start">{t('verify')}</Button>
          </form>
        )}
        {phase === 'open' && (
          <>
            <p className="text-sm font-medium text-neutral-900" data-testid="appeal-account-status">{t(status === 'banned' ? 'statusBanned' : 'statusSuspended')}</p>
            <h2 className="text-base font-semibold text-neutral-900">{t('sanctionsHeading')}</h2>
            {sanctions.length === 0 && <p className="text-sm text-neutral-600">{t('noSanctions')}</p>}
            <ul className="flex flex-col gap-4">
              {sanctions.map((s) => (
                <SanctionItem key={s.sanctionId} s={s} token={token} onChanged={() => { setNotice('appealSent'); void refresh(token); }} onError={fail} />
              ))}
            </ul>
            {notice === 'appealSent' && <p role="status" className="text-sm text-success">{t('appealSent')}</p>}
            <Button type="button" variant="outline" onClick={signOut} disabled={pending} className="self-start">{t('signOut')}</Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function SanctionItem({ s, token, onChanged, onError }: { s: AppealSanction; token: string; onChanged: () => void; onError: (c: AppealAccessErrorCode) => void }) {
  const t = useTranslations('auth.appealAccess');
  const [statement, setStatement] = useState('');
  const [pending, start] = useTransition();
  const label = s.appealStatus === null ? 'appealNone' : s.appealStatus === 'submitted' ? 'appealSubmitted' : s.appealStatus === 'upheld' ? 'appealUpheld' : 'appealOverturned';
  return (
    <li className="rounded-md border border-neutral-200 p-3" data-testid="appeal-sanction">
      <p className="text-sm font-medium text-neutral-900">{t(`action.${s.action}`)}</p>
      <p className="whitespace-pre-wrap text-sm text-neutral-700">{s.reason}</p>
      <p className="mt-1 text-xs text-neutral-500">{t(label)}</p>
      {s.appealReviewReason && <p className="mt-1 text-xs text-neutral-500">{t('reviewReasonLabel')}</p>}
      {s.appealReviewReason && <p className="whitespace-pre-wrap text-sm text-neutral-700">{s.appealReviewReason}</p>}
      {s.appealStatus === null && (
        <form className="mt-3 flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await submitAppealAction(token, s.sanctionId, statement); if (r.ok) onChanged(); else onError(r.code); }); }}>
          <Label htmlFor={`st-${s.sanctionId}`}>{t('statementLabel')}</Label>
          <Textarea id={`st-${s.sanctionId}`} value={statement} onChange={(e) => setStatement(e.target.value)} minLength={10} maxLength={1000} required />
          <Button type="submit" disabled={pending} className="self-start">{t('submitAppeal')}</Button>
        </form>
      )}
      {s.appealId && <Thread appealId={s.appealId} token={token} decided={s.appealStatus !== 'submitted'} onError={onError} />}
    </li>
  );
}

function Thread({ appealId, token, decided, onError }: { appealId: string; token: string; decided: boolean; onError: (c: AppealAccessErrorCode) => void }) {
  const t = useTranslations('auth.appealAccess');
  const [messages, setMessages] = useState<AppealMessage[] | null>(null);
  const [body, setBody] = useState('');
  const [pending, start] = useTransition();
  const load = () => start(async () => { const r = await loadAppealMessagesAction(token, appealId); if (r.ok) setMessages(r.data); else onError(r.code); });
  return (
    <div className="mt-3 border-t border-neutral-200 pt-3">
      <h3 className="text-sm font-semibold text-neutral-900">{t('messagesHeading')}</h3>
      {messages === null ? (
        <Button type="button" variant="outline" size="sm" onClick={load} disabled={pending}>{t('showMessages')}</Button>
      ) : (
        <>
          {messages.length === 0 && <p className="text-sm text-neutral-600">{t('noMessages')}</p>}
          <ul className="flex flex-col gap-2">
            {messages.map((m) => (
              <li key={m.id} className="text-sm"><span className="font-medium text-neutral-900">{t(m.author === 'customer' ? 'fromYou' : 'fromReviewer')}</span><p className="whitespace-pre-wrap text-neutral-700">{m.body}</p></li>
            ))}
          </ul>
          {decided ? <p className="text-xs text-neutral-500">{t('decided')}</p> : (
            <form className="mt-2 flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await sendAppealMessageAction(token, appealId, body); if (r.ok) { setBody(''); setMessages([...(messages ?? []), r.data]); } else onError(r.code); }); }}>
              <Label htmlFor={`m-${appealId}`}>{t('messageLabel')}</Label>
              <Textarea id={`m-${appealId}`} value={body} onChange={(e) => setBody(e.target.value)} maxLength={1000} required />
              <Button type="submit" disabled={pending} className="self-start">{t('sendMessage')}</Button>
            </form>
          )}
        </>
      )}
    </div>
  );
}
