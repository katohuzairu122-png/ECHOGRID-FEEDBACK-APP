'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import QRCode from 'react-qr-code';
import { useLocale, useTranslations } from 'next-intl';
import type { QrCodeDto } from '@echo-grid-feedback/shared-types';
import { getQrCodeAction, regenerateQrCodeAction } from '@/lib/actions/qr-codes';
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui';
import { CompactCopyLink } from '@/components/compact-copy-link';
import { buildEnrollmentPosterSvg, parseQrSvg, posterFilename } from '@/lib/qr-print-template';

interface QrCodeDialogProps {
  branchId: string;
  branchName: string;
  /** QR-UX-04: printed on the branded A6 card. */
  businessName: string;
  canRegenerate?: boolean;
  /** See BranchFormDialog's identical prop -- Base UI's Trigger clones this element. */
  trigger: React.ReactElement<Record<string, unknown>>;
}

/**
 * Fetches on open rather than receiving QR data as a prop from the branches
 * list -- GET /branches/:id/qr-code lazily CREATES a code on first call
 * (QR Engagement Block 2), so eagerly fetching for every branch on list-page
 * load would auto-create a code for branches nobody has asked about yet.
 * Re-fetches every time the dialog re-opens (cheap, low-frequency
 * interaction) rather than trusting stale local state, in case the code was
 * regenerated from another tab/session.
 *
 * The scannable URL is built from window.location.origin, not a new env
 * var: the dashboard and the public /feedback/[token] page (Block 3) are
 * the SAME Next.js deployment, so wherever this page is being served from
 * is, by definition, the correct host for the customer-facing URL too.
 */
export function QrCodeDialog({ branchId, branchName, businessName, canRegenerate = true, trigger }: QrCodeDialogProps) {
  const [open, setOpen] = useState(false);
  const [qrCode, setQrCode] = useState<QrCodeDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const svgContainerRef = useRef<HTMLDivElement>(null);
  const joinSvgRef = useRef<HTMLDivElement>(null);
  const locale = useLocale();
  // i18n & Multi-Currency Block 5.
  const t = useTranslations('branches.qr');

  useEffect(() => {
    if (!open) return;
    setError(null);
    startTransition(async () => {
      try {
        setQrCode(await getQrCodeAction(branchId));
      } catch {
        setError(t('loadError'));
      }
    });
  }, [open, branchId, startTransition, t]);

  const feedbackUrl =
    qrCode && typeof window !== 'undefined' ? `${window.location.origin}/feedback/${qrCode.token}` : '';

  // QR-UX-02/03/04: the branch enrollment entry (existing /loyalty/[token] route; the signed token already carries business and branch).
  const joinUrl = qrCode && typeof window !== 'undefined' ? `${window.location.origin}/loyalty/${qrCode.token}` : '';

  const handleRegenerate = () => {
    const confirmed = confirm(t('regenerateConfirm'));
    if (!confirmed) return;

    startTransition(async () => {
      try {
        setQrCode(await regenerateQrCodeAction(branchId));
      } catch {
        setError(t('regenerateError'));
      }
    });
  };

  const saveSvg = (markup: string, filename: string) => {
    const blob = new Blob([markup], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  };

  /** Retained for backward compatibility: the plain feedback QR symbol only. */
  const handleDownload = () => {
    const svg = svgContainerRef.current?.querySelector('svg');
    if (!svg) return;
    saveSvg(new XMLSerializer().serializeToString(svg), `${branchName.replace(/\s+/g, '-').toLowerCase()}-qr-code.svg`);
  };

  /** QR-UX-07: the primary download is the complete, print-ready A6 card (vector QR, self-contained, no external requests). */
  const handleDownloadCard = () => {
    const svg = joinSvgRef.current?.querySelector('svg');
    const qr = svg ? parseQrSvg(new XMLSerializer().serializeToString(svg)) : null;
    if (!qr) {
      setError(t('cardError'));
      return;
    }
    const markup = buildEnrollmentPosterSvg({
      qr,
      businessName,
      branchName,
      businessWideLabel: t('card.allBranches'),
      direction: locale === 'ar' ? 'rtl' : 'ltr',
      labels: {
        scanToJoin: t('card.scanToJoin'),
        scan: t('card.scan'),
        join: t('card.join'),
        earn: t('card.earn'),
        paymentMethods: t('card.paymentMethods'),
        poweredBy: t('card.poweredBy'),
      },
    });
    saveSvg(markup, posterFilename(businessName, branchName));
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={trigger} />
      <DialogContent>
        <DialogTitle>{t('title')}</DialogTitle>
        <DialogDescription>{branchName}</DialogDescription>

        <div className="mt-4 flex flex-col items-center gap-4">
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}

          {!qrCode && !error && <p className="py-12 text-sm text-neutral-500">{t('loading')}</p>}

          {qrCode && (
            <>
              <div ref={svgContainerRef} className="rounded-lg border border-neutral-200 p-4">
                <QRCode value={feedbackUrl} size={192} />
              </div>
              <CompactCopyLink
                url={joinUrl}
                label={t('joinLinkLabel')}
                copyLabel={t('copy')}
                copiedLabel={t('copied')}
                copyFailedLabel={t('copyFailed')}
              />
              <CompactCopyLink
                url={feedbackUrl}
                label={t('feedbackLinkLabel')}
                copyLabel={t('copy')}
                copiedLabel={t('copied')}
                copyFailedLabel={t('copyFailed')}
              />
              {/* Off-screen vector source for the printable join card; never shown. */}
              <div ref={joinSvgRef} aria-hidden="true" className="sr-only">
                <QRCode value={joinUrl} size={192} />
              </div>
              <div className="flex w-full flex-wrap justify-center gap-2">
                <Button type="button" size="sm" onClick={handleDownloadCard}>
                  {t('downloadCardButton')}
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={handleDownload}>
                  {t('downloadButton')}
                </Button>
                {canRegenerate && (<Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleRegenerate}
                  disabled={pending}
                >
                  {pending ? t('working') : t('regenerateButton')}
                </Button>)}
              </div>
            </>
          )}
        </div>

        <div className="mt-6 flex justify-end">
          <DialogClose render={<Button type="button" variant="ghost" />}>{t('close')}</DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
}
