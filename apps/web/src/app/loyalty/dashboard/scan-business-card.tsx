'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { navigateFromCamera } from '@/lib/camera-routes';
import { useTranslations } from 'next-intl';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';
import { QrCameraScanner } from '@/components/qr-camera-scanner';
import { businessQrTarget } from '@/lib/business-qr-target';

/** How long the page waits for the business page to take over before offering Retry and Cancel (the loading state always resolves). */
export const OPEN_SLOW_AFTER_MS = 12_000;

/**
 * Customer account: scan a business's QR code with the device camera, a keyboard-emulating hardware scanner (USB or Bluetooth,
 * typing into the labelled field and ending with Enter) or a pasted link, then continue on the same page the printed code opens
 * (where the customer can join that business). A scan only navigates; it never joins, grants points or redeems anything by itself.
 * Text that is not a business QR code is refused and nothing is opened. The hardware input is a single ordinary field that only
 * receives keys while the customer has focused it: nothing captures the keyboard globally, and the value is cleared at once and never logged.
 */
export function ScanBusinessCard({ onTarget, disabled = false, compact = false }: { onTarget?: (path: string) => void; disabled?: boolean; compact?: boolean } = {}) {
  const t = useTranslations('loyalty.customer.scanBusiness');
  const id = useId();
  const [rejected, setRejected] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);
  const [typed, setTyped] = useState('');
  const openedRef = useRef(false);

  useEffect(() => {
    if (!opening) return undefined;
    const timer = setTimeout(() => setSlow(true), OPEN_SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, [opening]);

  function open(target: string) {
    setRejected(false);
    setSlow(false);
    setOpening(target);
    openedRef.current = true;
    navigateFromCamera(target);
  }

  function handleDetect(value: string) {
    // One navigation per scan: a duplicate detection (camera frame, scanner echo) while opening is ignored.
    if (opening || disabled) return;
    const target = businessQrTarget(value);
    if (!target) {
      setRejected(true);
      return;
    }
    if (onTarget) { setRejected(false); onTarget(target); } else open(target);
  }

  function cancel() {
    setOpening(null);
    setSlow(false);
    openedRef.current = false;
    if (typeof window !== 'undefined') window.stop?.();
  }

  function submitTyped(event?: { preventDefault(): void }) {
    event?.preventDefault();
    const value = typed;
    setTyped('');
    if (value.trim()) handleDetect(value);
  }

  return (
    <Card>
      <CardHeader>
        {/* CX-LOYALTY-UNIFIED-01: inside the My Loyalty "Join a business" panel the summary already names the section. */}
        {compact ? null : <CardTitle>{t('title')}</CardTitle>}
        <CardDescription>{t('body')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <QrCameraScanner
          onDetect={handleDetect}
          namespace="loyalty.customer.scanBusiness"
          allowImageUpload
        />
        <form onSubmit={submitTyped} className="space-y-2">
          <label className="block text-sm font-medium" htmlFor={id}>
            {t('scannerInputLabel')}
          </label>
          <p id={id + "-hint"} className="text-xs text-neutral-600">
            {t('scannerInputHint')}
          </p>
          <div className="flex gap-2">
            <input
              id={id}
              name="business-qr-input"
              type="text"
              dir="ltr"
              value={typed}
              onChange={(event) => setTyped(event.currentTarget.value)}
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              maxLength={6000}
              aria-describedby={id + "-hint"}
              className="min-w-0 flex-1 rounded-md border border-neutral-300 px-3 py-2 text-sm"
            />
            <Button type="submit" variant="outline" disabled={disabled || !typed.trim() || Boolean(opening)}>
              {t('scannerInputSubmit')}
            </Button>
          </div>
        </form>
        {rejected ? (
          <p role="alert" className="text-sm text-danger">
            {t('notBusinessQr')}
          </p>
        ) : null}
        {opening ? (
          <div role="status" className="space-y-2 text-sm">
            <p>{slow ? t('openingSlow') : t('opening')}</p>
            <div className="flex gap-2">
              {slow ? (
                <Button type="button" onClick={() => open(opening)}>
                  {t('retry')}
                </Button>
              ) : null}
              <Button type="button" variant="outline" onClick={cancel}>
                {t('cancel')}
              </Button>
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
