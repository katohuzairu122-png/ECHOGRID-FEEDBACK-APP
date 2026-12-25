'use client';
import QRCode from 'react-qr-code';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Button } from '@/components/ui';
import {
  refreshCustomerQrAction,
  type CustomerQrCredential,
} from '@/lib/actions/loyalty-customer';
import { isQrExpired, msUntilRotation, QR_ROTATE_RETRY_MS } from '@/lib/customer-qr-rotation';

/**
 * Renewable customer identity QR (CUSTOMER-QR-ROTATION-01). Valid up to 24 hours and renewed automatically before it
 * expires, including when the tab returns to the foreground. A successful transaction never invalidates it.
 * HFR-08C (owner decision): the customer has no manual rotate or revoke control; renewal is automatic, and emergency revocation is a
 * server-side operation that never touches the customer ID, memberships or ledgers (the revoke action remains in lib/actions).
 */
export function CustomerQrDisplay({ token, expiresAt, initialExpiryLabel, caption }: CustomerQrCredential & { initialExpiryLabel?: string; caption?: string }) {
  const t = useTranslations('loyalty.customer.qrPage');
  const format = useFormatter();
  const [qr, setQr] = useState<CustomerQrCredential>({ token, expiresAt });
  const [now, setNow] = useState(() => Date.now());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const enlarged = useRef<HTMLDialogElement>(null);
  const [big, setBig] = useState(false);
  const common = useTranslations('common.workspace');

  const run = useCallback(
    async (action: () => Promise<CustomerQrCredential>) => {
      if (inFlight.current) return;
      inFlight.current = true;
      setBusy(true);
      try {
        setQr(await action());
        setError(null);
      } catch {
        setError(t('renewError'));
      } finally {
        inFlight.current = false;
        setBusy(false);
        setNow(Date.now());
      }
    },
    [t],
  );

  useEffect(() => {
    if (big) enlarged.current?.showModal?.();
  }, [big]);

  useEffect(() => {
    setNow(Date.now());
    const wait = msUntilRotation(qr.expiresAt, Date.now());
    const timer = setTimeout(
      () => void run(refreshCustomerQrAction),
      wait === 0 ? QR_ROTATE_RETRY_MS : wait,
    );
    const onVisible = () => {
      if (
        document.visibilityState === 'visible' &&
        msUntilRotation(qr.expiresAt, Date.now()) === 0
      ) {
        void run(refreshCustomerQrAction);
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    onVisible();
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [qr.expiresAt, run]);

  const expired = isQrExpired(qr.expiresAt, now);
  return (
    <div className="w-full space-y-4" aria-busy={busy}>
      {expired ? (
        <>
          <p role="status" aria-live="polite">
            {busy ? t('renewing') : t('expired')}
          </p>
          {/* Recovery only: automatic renewal retries on its own, and this is the one control left once a code has lapsed. */}
          <Button disabled={busy} onClick={() => void run(refreshCustomerQrAction)}>
            {busy ? t('renewing') : t('renew')}
          </Button>
        </>
      ) : (
        <>
          <div data-keep-light="" className="mx-auto w-fit max-w-full bg-white p-3 sm:p-4">
            <QRCode value={qr.token} size={220} title={t('qrTitle')} />
          </div>
          {caption ? <p className="text-center">{caption}</p> : null}
          <div className="flex justify-center">
            <Button type="button" variant="ghost" onClick={() => setBig(true)}>
              {t('enlarge')}
            </Button>
          </div>
          <dialog ref={enlarged} aria-label={t('qrTitle')} onClose={() => setBig(false)} className="m-auto max-w-[calc(100vw-1.5rem)] rounded-lg p-3">
            {big ? (
              <>
                <div data-keep-light="" className="w-fit max-w-full bg-white p-3">
                  <QRCode value={qr.token} size={288} title={t('qrTitle')} />
                </div>
                <form method="dialog" className="mt-2 flex justify-end">
                  <Button type="submit">{common('close')}</Button>
                </form>
              </>
            ) : null}
          </dialog>
          <details>
            <summary>{t('manualEntry')}</summary>
            <p className="break-all text-xs" dir="ltr">
              {qr.token}
            </p>
          </details>
          <p className="flex flex-wrap gap-x-1 text-sm">
            <span>{t('validUntil')}</span>
            <time dateTime={qr.expiresAt}>
              {/* SSR and browser ICU coverage can differ (for example Luganda).
                  Reuse the server's initial label; only a later client rotation
                  needs to format a new expiry on the device. */}
              {qr.expiresAt === expiresAt && initialExpiryLabel !== undefined
                ? initialExpiryLabel
                : format.dateTime(new Date(qr.expiresAt), { dateStyle: 'medium', timeStyle: 'short' })}
            </time>
            <span>({t('autoRenew')})</span>
          </p>
        </>
      )}
      {error ? <p role="alert">{error}</p> : null}
    </div>
  );
}
