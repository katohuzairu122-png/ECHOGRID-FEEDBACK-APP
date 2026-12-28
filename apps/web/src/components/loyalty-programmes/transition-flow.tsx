'use client';

import { useEffect, useId, useRef, useState, useTransition } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle, Input, Label } from '@/components/ui';
import {
  activateSecondFactorAction, confirmSecondFactorAction, enrolSecondFactorAction, executeTransitionAction, previewTransitionAction,
  type TransitionErrorCode, type TransitionPreviewView,
} from '@/lib/actions/loyalty-transition';

/** One window per decision: a centred dialog on desktop and a bottom sheet on phones (the same pattern as the Starter set-up). */
const SHEET = 'max-w-xl max-sm:top-auto max-sm:bottom-0 max-sm:left-0 max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-b-none max-sm:rounded-t-2xl';
type Stage = 'review' | 'acknowledge' | 'verify' | 'confirm' | 'done';
const ORDER: Stage[] = ['review', 'acknowledge', 'verify', 'confirm'];
type Setup = { stage: 'idle' } | { stage: 'created'; secret: string; uri: string };
export interface TransitionMfaState { enrolled: boolean; available: boolean }

/**
 * D12-TRANSITION-FINAL-R02 (Phase B): the Owner replacement experience, inside the programme workspace. It only presents what the API computed (the impact is read
 * under the business lock and bound to a digest), collects the explicit acknowledgement, the password plus authenticator code, and the final confirmation. It is NOT a
 * second engine: every step calls the one canonical API, and the server enforces Owner-only, the digest, the one-time second-factor proof and liability reconciliation.
 */
export function TransitionFlow({ programmeId, programmeLabel, currentLabel, mfa }: { programmeId: string; programmeLabel: string; currentLabel: string; mfa: TransitionMfaState }) {
  const t = useTranslations('loyalty.programmes.transition');
  const g = useTranslations('loyalty.guidance');
  const common = useTranslations('common');
  const auth = useTranslations('auth.login');
  const router = useRouter();
  const format = useFormatter();
  const ids = { ack: useId(), password: useId(), code: useId(), setupPassword: useId(), setupCode: useId() };
  const [open, setOpen] = useState(false);
  const [stage, setStage] = useState<Stage>('review');
  const [preview, setPreview] = useState<TransitionPreviewView | null>(null);
  const [error, setError] = useState<TransitionErrorCode | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [enrolled, setEnrolled] = useState(mfa.enrolled);
  const [setup, setSetup] = useState<Setup>({ stage: 'idle' });
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupCode, setSetupCode] = useState('');
  const [proof, setProof] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const key = useRef<string>('');

  const reset = () => {
    setStage('review'); setPreview(null); setError(null); setAcknowledged(false); setSetup({ stage: 'idle' });
    setPassword(''); setCode(''); setSetupPassword(''); setSetupCode(''); setProof(null); key.current = '';
  };
  const close = () => { setOpen(false); reset(); };

  useEffect(() => {
    if (!open || preview) return;
    startTransition(async () => {
      const r = await previewTransitionAction(programmeId);
      if (r.ok) setPreview(r.preview); else setError(r.code);
    });
  }, [open, preview, programmeId]);

  const message = (code: TransitionErrorCode): string => {
    switch (code) {
      case 'WRONG_PASSWORD': return t('errPassword');
      case 'WRONG_CODE': return t('errCode');
      case 'LOCKED': return t('errLocked');
      case 'IMPACT_CHANGED': case 'ACKNOWLEDGEMENT_REQUIRED': return t('errChanged');
      case 'UNAVAILABLE': case 'MFA_UNAVAILABLE': return t('unavailable');
      default: return t('errFailed');
    }
  };

  const createKey = () => startTransition(async () => {
    setError(null);
    const r = await enrolSecondFactorAction(setupPassword);
    if (r.ok) { setSetup({ stage: 'created', secret: r.secret, uri: r.otpauthUri }); setSetupPassword(''); } else setError(r.code);
  });
  const activateKey = () => startTransition(async () => {
    setError(null);
    const r = await activateSecondFactorAction(setupCode);
    if (r.ok) { setEnrolled(true); setSetup({ stage: 'idle' }); setSetupCode(''); } else setError(r.code);
  });
  const verify = () => startTransition(async () => {
    if (!preview) return;
    setError(null);
    const r = await confirmSecondFactorAction({ programmeId, impactDigest: preview.impactDigest, password, code });
    setPassword(''); setCode('');
    if (r.ok) { setProof(r.proof); setStage('confirm'); } else setError(r.code);
  });
  const execute = () => startTransition(async () => {
    if (!preview || !proof) return;
    setError(null);
    if (!key.current) key.current = `ui-${crypto.randomUUID()}`;
    const r = await executeTransitionAction({ programmeId, impactDigest: preview.impactDigest, idempotencyKey: key.current, proof, ownerAcknowledged: acknowledged });
    if (r.ok) { setStage('done'); router.refresh(); } else { setError(r.code); if (r.code === 'PROOF_INVALID') { setProof(null); setStage('verify'); } }
  });

  const blocked = preview ? preview.eligibility.length > 0 || !preview.assessment.allowed : false;
  const n = ORDER.indexOf(stage) + 1;
  const impact = preview?.impact;
  const row = (label: string, value: number) => (
    <div className="flex items-baseline justify-between gap-3 border-b py-1.5 text-sm last:border-0"><dt className="text-neutral-600">{label}</dt><dd className="font-medium tabular-nums">{format.number(value)}</dd></div>
  );
  const failure = error ? <p role="alert" className="text-sm text-danger" data-testid="transition-error">{message(error)}</p> : null;

  return (
    <>
      <Button type="button" variant="outline" className="min-h-10" onClick={() => setOpen(true)} data-testid="transition-open">{t('entry')}</Button>
      <Dialog open={open} onOpenChange={(next) => { if (!next) close(); }}>
        <DialogContent className={SHEET} data-testid="transition-window">
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{stage === 'done' ? t('done') : `${t('step')} ${n} / ${ORDER.length}`}</DialogDescription>

          {stage === 'review' ? (
            <div className="mt-3 flex flex-col gap-3" data-testid="transition-review">
              <dl className="grid gap-2 text-sm sm:grid-cols-2">
                <div><dt className="text-neutral-600">{t('current')}</dt><dd className="font-medium break-words">{currentLabel || t('none')}</dd></div>
                <div><dt className="text-neutral-600">{t('proposed')}</dt><dd className="font-medium break-words">{programmeLabel}</dd></div>
              </dl>
              {impact ? (
                <dl className="rounded-lg border px-3">
                  {row(t('members'), impact.accountsWithBalance)}
                  {row(t('points'), impact.outstandingPoints)}
                  {row(t('rewards'), impact.availableEntitlements)}
                  {row(t('redemptions'), impact.unconfirmedRedemptions)}
                </dl>
              ) : null}
              {impact ? <p className="text-sm text-neutral-700">{t('liability')}</p> : null}
              {preview ? <p className="text-xs text-neutral-500"><span>{t('digest')}: </span><code dir="ltr" title={preview.impactDigest}>{preview.impactDigest.slice(0, 16)}</code></p> : null}
              {blocked ? <p role="alert" className="text-sm text-danger">{t('errFailed')}</p> : failure}
            </div>
          ) : null}

          {stage === 'acknowledge' ? (
            <div className="mt-3 flex flex-col gap-3" data-testid="transition-acknowledge">
              <label htmlFor={ids.ack} className="flex items-start gap-2 text-sm">
                <input id={ids.ack} type="checkbox" className="mt-1 size-5" checked={acknowledged} onChange={(e) => setAcknowledged(e.target.checked)} data-testid="transition-ack" />
                <span>{t('ack')}</span>
              </label>
            </div>
          ) : null}

          {stage === 'verify' ? (
            <div className="mt-3 flex flex-col gap-3" data-testid="transition-verify">
              {!mfa.available ? <p role="alert" className="text-sm text-danger">{t('unavailable')}</p> : !enrolled ? (
                <div className="flex flex-col gap-3" data-testid="transition-setup">
                  <p className="text-sm text-neutral-700">{t('setupHelp')}</p>
                  {setup.stage === 'idle' ? (
                    <>
                      <Label htmlFor={ids.setupPassword}>{auth('passwordLabel')}</Label>
                      <Input id={ids.setupPassword} type="password" autoComplete="current-password" value={setupPassword} onChange={(e) => setSetupPassword(e.target.value)} />
                      <Button type="button" className="min-h-11" disabled={pending || setupPassword.length === 0} onClick={createKey}>{t('setupStart')}</Button>
                    </>
                  ) : (
                    <>
                      <code dir="ltr" className="break-all rounded bg-neutral-100 p-2 text-sm" data-testid="transition-secret">{setup.secret}</code>
                      <a className="text-sm underline" href={setup.uri}>{t('setupStart')}</a>
                      <Label htmlFor={ids.setupCode}>{t('code')}</Label>
                      <Input id={ids.setupCode} dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={setupCode} onChange={(e) => setSetupCode(e.target.value.replace(/\D/g, ''))} />
                      <Button type="button" className="min-h-11" disabled={pending || setupCode.length !== 6} onClick={activateKey}>{t('setupActivate')}</Button>
                    </>
                  )}
                  {failure}
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  <p className="text-sm text-neutral-700">{t('verifyHelp')}</p>
                  <Label htmlFor={ids.password}>{auth('passwordLabel')}</Label>
                  <Input id={ids.password} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
                  <Label htmlFor={ids.code}>{t('code')}</Label>
                  <Input id={ids.code} dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} data-testid="transition-code" />
                  {failure}
                </div>
              )}
            </div>
          ) : null}

          {stage === 'confirm' ? (
            <div className="mt-3 flex flex-col gap-3" data-testid="transition-confirm">
              <p className="text-sm">{t('confirmBody')}</p>
              {failure}
            </div>
          ) : null}

          {stage === 'done' ? <p className="mt-3 text-sm" role="status" data-testid="transition-done">{t('done')}</p> : null}

          <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            {stage === 'done' ? <Button type="button" className="min-h-11" onClick={close}>{g('done')}</Button> : (
              <>
                <Button type="button" variant="outline" className="min-h-11" onClick={close}>{common('actions.cancel')}</Button>
                {stage !== 'review' ? <Button type="button" variant="outline" className="min-h-11" disabled={pending} onClick={() => setStage(ORDER[Math.max(0, n - 2)] ?? 'review')}>{g('back')}</Button> : null}
                {stage === 'review' ? <Button type="button" className="min-h-11" disabled={!preview || blocked || pending} onClick={() => setStage('acknowledge')}>{g('next')}</Button> : null}
                {stage === 'acknowledge' ? <Button type="button" className="min-h-11" disabled={!acknowledged} onClick={() => setStage('verify')}>{g('next')}</Button> : null}
                {stage === 'verify' && enrolled && mfa.available ? <Button type="button" className="min-h-11" disabled={pending || password.length === 0 || code.length !== 6} onClick={verify} data-testid="transition-verify-submit">{g('next')}</Button> : null}
                {stage === 'confirm' ? <Button type="button" className="min-h-11" disabled={pending || !proof} onClick={execute} data-testid="transition-execute">{t('confirmCta')}</Button> : null}
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Transition audit history (executed replacements, newest first). */
export function TransitionHistory({ rows }: { rows: { id: string; at: string; programmeLabel: string; impactDigest: string | null; outstandingPoints: number | null; availableEntitlements: number | null }[] }) {
  const t = useTranslations('loyalty.programmes.transition');
  const format = useFormatter();
  return (
    <section aria-labelledby="transition-history-title" data-testid="transition-history">
      <h2 id="transition-history-title" className="mb-2 font-semibold">{t('historyTitle')}</h2>
      {rows.length === 0 ? <p className="text-sm text-neutral-600">{t('historyEmpty')}</p> : (
        <ul className="flex flex-col gap-2">
          {rows.map((r) => (
            <li key={r.id} className="rounded-lg border p-3 text-sm">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-medium">{format.dateTime(new Date(r.at), { dateStyle: 'medium', timeStyle: 'short' })}</span>
                <span className="break-words">{r.programmeLabel}</span>
                {r.impactDigest ? <span className="text-xs text-neutral-500">{t('digest')}: <code dir="ltr">{r.impactDigest.slice(0, 12)}</code></span> : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
