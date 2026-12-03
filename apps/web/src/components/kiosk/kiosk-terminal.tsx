'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { QrCameraScanner } from '@/components/qr-camera-scanner';
import { KIOSK_RESULT_VISIBLE_MS, classifyCheckin, isCredentialShaped, newNonce, sessionStatus, type CheckinOutcome, type KioskSession } from '@/lib/kiosk-terminal-session';

const KEY = 'tentaship.kiosk.session';
type Phase = { name: 'pairing'; notice?: 'expired' | 'ended' | 'bad' } | { name: 'ready' } | { name: 'processing' } | { name: 'result'; outcome: CheckinOutcome; displayRef?: string };

const read = (): KioskSession | null => { try { const v = sessionStorage.getItem(KEY); return v ? (JSON.parse(v) as KioskSession) : null; } catch { return null; } };
const write = (s: KioskSession | null) => { try { if (s) sessionStorage.setItem(KEY, JSON.stringify(s)); else sessionStorage.removeItem(KEY); } catch { /* storage may be blocked; the terminal then re-pairs on reload */ } };

/**
 * The customer-facing kiosk screen. It records a VISIT only (a QR scan never proves a purchase and awards nothing) and shows no customer detail: success shows
 * an opaque reference, every refusal is one generic message. The credential lives in sessionStorage for this tab only, the session expires after a fixed time and
 * ends the moment the API reports the terminal revoked (401). After each result the screen returns to scanning on its own.
 */
export function KioskTerminal() {
  const t = useTranslations('loyalty.kioskOperational');
  const [phase, setPhase] = useState<Phase>({ name: 'pairing' });
  const [value, setValue] = useState('');
  const sessionRef = useRef<KioskSession | null>(null);
  const busyRef = useRef(false);

  const endSession = useCallback((notice: 'expired' | 'ended' | 'bad') => { sessionRef.current = null; write(null); setValue(''); setPhase({ name: 'pairing', notice }); }, []);

  useEffect(() => {
    const stored = read();
    const status = sessionStatus(stored, Date.now());
    if (stored && status === 'active') { sessionRef.current = stored; setPhase({ name: 'ready' }); }
    else if (stored) endSession(status === 'expired' ? 'expired' : 'bad');
  }, [endSession]);

  // Session expiry also applies while the screen sits idle.
  useEffect(() => {
    const timer = setInterval(() => { if (sessionRef.current && sessionStatus(sessionRef.current, Date.now()) !== 'active') endSession('expired'); }, 30_000);
    return () => clearInterval(timer);
  }, [endSession]);

  // Results clear themselves: the next customer never sees the previous result.
  useEffect(() => {
    if (phase.name !== 'result') return;
    const timer = setTimeout(() => setPhase({ name: 'ready' }), KIOSK_RESULT_VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [phase]);

  function pair(e: React.FormEvent) {
    e.preventDefault();
    const credential = value.trim();
    if (!isCredentialShaped(credential)) { setPhase({ name: 'pairing', notice: 'bad' }); return; }
    const session = { credential, pairedAtMs: Date.now() };
    sessionRef.current = session; write(session); setValue(''); setPhase({ name: 'ready' });
  }

  async function submit(token: string) {
    const session = sessionRef.current;
    if (!session || busyRef.current) return;
    if (sessionStatus(session, Date.now()) !== 'active') { endSession('expired'); return; }
    busyRef.current = true;
    setPhase({ name: 'processing' });
    try {
      const res = await fetch('/kiosk/api/checkin', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-kiosk-credential': session.credential }, body: JSON.stringify({ customerQrToken: token, nonce: newNonce() }), cache: 'no-store' });
      const body = (await res.json().catch(() => null)) as { status?: number; code?: string; displayRef?: string } | null;
      const outcome = classifyCheckin(typeof body?.status === 'number' ? body.status : 0, body?.code);
      if (outcome === 'session_ended') { endSession('ended'); return; }
      setPhase({ name: 'result', outcome, ...(body?.displayRef ? { displayRef: body.displayRef } : {}) });
    } catch {
      setPhase({ name: 'result', outcome: 'error' });
    } finally {
      busyRef.current = false;
    }
  }

  const shell = 'mx-auto flex min-h-screen max-w-xl flex-col items-center justify-center gap-6 p-6 text-center';
  if (phase.name === 'pairing') {
    return (
      <main className={shell} data-testid="kiosk-pairing">
        <h1 className="text-2xl font-semibold">{t('pairTitle')}</h1>
        <p className="text-sm text-neutral-600">{t('pairHelp')}</p>
        <form onSubmit={pair} className="flex w-full flex-col gap-3">
          <label className="sr-only" htmlFor="kiosk-credential">{t('credential')}</label>
          <input id="kiosk-credential" type="password" autoComplete="off" spellCheck={false} dir="ltr" value={value} onChange={(e) => setValue(e.target.value)} className="h-11 rounded-md border px-3 text-sm" />
          <button type="submit" className="h-11 rounded-md bg-neutral-900 px-4 text-sm font-medium text-white">{t('pair')}</button>
        </form>
        {phase.notice ? <p role="alert" className="text-sm text-red-700" data-testid="kiosk-pair-notice">{t(`notice.${phase.notice}`)}</p> : null}
      </main>
    );
  }
  return (
    <main className={shell} data-testid="kiosk-terminal">
      <h1 className="text-3xl font-semibold">{t('title')}</h1>
      <p className="text-sm text-neutral-600">{t('visitOnly')}</p>
      {phase.name === 'ready' ? (
        <div className="flex w-full flex-col items-center gap-4" data-testid="kiosk-ready">
          <p className="text-lg">{t('scanPrompt')}</p>
          <QrCameraScanner large onDetect={(v) => void submit(v)} />
        </div>
      ) : null}
      {phase.name === 'processing' ? <p role="status" className="text-xl" data-testid="kiosk-processing">{t('processing')}</p> : null}
      {phase.name === 'result' ? (
        <div role="status" className={`w-full rounded-lg border p-6 ${phase.outcome === 'recorded' ? 'border-green-400 bg-green-50' : 'border-amber-400 bg-amber-50'}`} data-testid={`kiosk-result-${phase.outcome}`}>
          <p className="text-2xl font-semibold">{t(`result.${phase.outcome}.title`)}</p>
          <p className="mt-1 text-sm">{t(`result.${phase.outcome}.body`)}</p>
          {phase.displayRef ? <p className="mt-2 font-mono text-xs text-neutral-500" dir="ltr">{phase.displayRef}</p> : null}
          <button type="button" onClick={() => setPhase({ name: 'ready' })} className="mt-4 h-10 rounded-md border px-4 text-sm">{t('next')}</button>
        </div>
      ) : null}
      <button type="button" onClick={() => endSession('ended')} className="text-xs text-neutral-500 underline" data-testid="kiosk-unpair">{t('unpair')}</button>
    </main>
  );
}
