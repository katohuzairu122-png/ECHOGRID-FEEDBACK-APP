'use client';
import QRCode from 'react-qr-code';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Button } from '@/components/ui';
import {
  refreshCustomerQrAction,
  revokeCustomerQrAction,
  type CustomerQrCredential,
} from '@/lib/actions/loyalty-customer';
import { isQrExpired, msUntilRotation, QR_ROTATE_RETRY_MS } from '@/lib/customer-qr-rotation';

/**
 * Renewable customer identity QR (CUSTOMER-QR-ROTATION-01). Valid up to 24 hours and renewed automatically before it
 * expires, including when the tab returns to the foreground. A successful transaction never invalidates it. The
 * "Replace QR" action revokes every earlier code server-side and shows a fresh one.
 */
export function CustomerQrDisplay({ token, expiresAt, initialExpiryLabel }: CustomerQrCredential & { initialExpiryLabel?: string }) {
  const t = useTranslations('loyalty.customer.qrPage');
  const format = useFormatter();
  const [qr, setQr] = useState<CustomerQrCredential>({ token, expiresAt });
  const [now, setNow] = useState(() => Date.now());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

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
        <p role="status" aria-live="polite">
          {busy ? t('renewing') : t('expired')}
        </p>
      ) : (
        <>
          <div data-keep-light="" className="w-fit max-w-full bg-white p-3 sm:p-4">
            <QRCode value={qr.token} size={220} title={t('qrTitle')} />
          </div>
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
      <div className="flex flex-wrap gap-3">
        <Button disabled={busy} onClick={() => void run(refreshCustomerQrAction)}>
          {busy ? t('renewing') : t('renew')}
        </Button>
        <Button disabled={busy} onClick={() => void run(revokeCustomerQrAction)}>
          {t('replace')}
        </Button>
      </div>
    </div>
  );
}
