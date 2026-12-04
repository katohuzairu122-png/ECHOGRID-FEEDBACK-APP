'use client';
import { useCallback, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button, Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui';
import { loadCardQrAction, type CardQrResult } from '@/lib/actions/loyalty-customer';
import { CustomerQrDisplay } from '@/app/loyalty/dashboard/qr/customer-qr-display';

/**
 * "Show QR" on a loyalty card. Opens an accessible dialog and lazily loads the existing identity-only customer QR
 * (same endpoint, expiry, revocation and renewal as the QR page). No token is rendered into the card's server HTML and
 * nothing here grants points, stamps or rewards: a scan is identity only.
 */
export function CardQrAction() {
  const t = useTranslations('loyalty.customer.cardQr');
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<CardQrResult | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setResult(await loadCardQrAction());
    } catch {
      setResult({ status: 'unavailable' });
    } finally {
      setLoading(false);
    }
  }, []);

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) void load();
    else setResult(null); // drop the credential from memory when closed
  };

  return (
    <>
      <Button type="button" className="min-h-12 w-full" onClick={() => onOpenChange(true)} data-testid="card-show-qr">
        {t('show')}
      </Button>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="w-[calc(100%-1.5rem)]">
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
          <div className="mt-4 space-y-4" aria-busy={loading}>
            {loading ? <p role="status">{t('loading')}</p> : null}
            {!loading && result?.status === 'ok' ? <CustomerQrDisplay token={result.token} expiresAt={result.expiresAt} /> : null}
            {!loading && result && result.status !== 'ok' ? (
              <div className="space-y-2">
                <p role="alert" data-testid="card-qr-error">{result.status === 'unauthorized' ? t('unauthorized') : t('unavailable')}</p>
                {result.status === 'unavailable' ? <Button type="button" variant="outline" onClick={() => void load()}>{t('retry')}</Button> : null}
              </div>
            ) : null}
            <p className="text-sm" data-testid="card-qr-note">{t('note')}</p>
            <DialogClose render={<Button type="button" variant="outline" className="min-h-12" />}>{t('close')}</DialogClose>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
