'use client';

import { useState } from 'react';
import { navigateFromCamera } from '@/lib/camera-routes';
import { useTranslations } from 'next-intl';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';
import { QrCameraScanner } from '@/components/qr-camera-scanner';
import { businessQrTarget } from '@/lib/business-qr-target';

/**
 * Customer account: scan a business's QR code with the device camera without leaving the app, then continue on the same
 * page the printed code opens (where the customer can join that business). A scan only navigates; it never joins, grants
 * points or redeems anything by itself. Text that is not a business QR code is refused and nothing is opened.
 */
export function ScanBusinessCard() {
  const t = useTranslations('loyalty.customer.scanBusiness');
  const [rejected, setRejected] = useState(false);

  function handleDetect(value: string) {
    const target = businessQrTarget(value);
    if (!target) {
      setRejected(true);
      return;
    }
    setRejected(false);
    navigateFromCamera(target);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <CardDescription>{t('body')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <QrCameraScanner
          onDetect={handleDetect}
          namespace="loyalty.customer.scanBusiness"
          allowImageUpload
        />
        {rejected ? (
          <p role="alert" className="text-sm text-danger">
            {t('notBusinessQr')}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
