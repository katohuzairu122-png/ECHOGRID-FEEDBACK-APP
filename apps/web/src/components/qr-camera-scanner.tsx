'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui';
import { decodeImageData, readPixels } from '@/lib/qr-decode';

interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<{ rawValue: string }[]>;
}
type BarcodeDetectorCtor = new (opts: { formats: string[] }) => BarcodeDetectorLike;

function getDetectorCtor(): BarcodeDetectorCtor | undefined {
  return (globalThis as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
}

/**
 * Camera QR scanner for the cashier tab. Uses the browser's built-in BarcodeDetector where it exists and
 * otherwise a bundled local decoder (jsQR). The caller's manual lookup remains available.
 * The camera stops as soon as a code is read, on Stop, or on unmount. A detected value is reported once and
 * is never logged or placed in a URL.
 */
export function QrCameraScanner({
  onDetect,
  large = false,
  namespace = 'loyalty.staff.serve',
  allowImageUpload = false,
}: {
  onDetect: (value: string) => void;
  /** Message namespace for the scanner's wording (cashier wording by default; the customer account passes its own). */
  namespace?: 'loyalty.staff.serve' | 'loyalty.customer.scanBusiness';
  /** Optional local-only QR photo fallback for customer enrollment. Never enabled for cashier transactions. */
  allowImageUpload?: boolean;
  /** Cashier landing: one very large primary Scan button. */
  large?: boolean;
}) {
  const t = useTranslations(namespace as 'loyalty.staff.serve');
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const generationRef = useRef(0);
  const runningRef = useRef(false);
  const [requesting, setRequesting] = useState(false);
  const [active, setActive] = useState(false);
  const [decodingImage, setDecodingImage] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const release = useCallback(() => {
    generationRef.current += 1;
    runningRef.current = false;
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const stop = useCallback(() => {
    release();
    setRequesting(false);
    setActive(false);
  }, [release]);

  useEffect(() => release, [release]);

  async function start() {
    if (runningRef.current) return;
    setMessage(null);
    if (window.isSecureContext === false) {
      setMessage(t('insecure'));
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setMessage(t('unsupported'));
      return;
    }
    // The document's Permissions-Policy is fixed when it loads. If it forbids the camera here, the browser would refuse before any prompt
    // and report the same error as a denial, so say so precisely (QR-SCAN-REPAIR-02). Browsers without the API fall through to the normal request.
    const policy = (document as { permissionsPolicy?: { allowsFeature?: (f: string) => boolean }; featurePolicy?: { allowsFeature?: (f: string) => boolean } });
    const allows = (policy.permissionsPolicy ?? policy.featurePolicy)?.allowsFeature;
    if (allows && (policy.permissionsPolicy ?? policy.featurePolicy)?.allowsFeature?.('camera') === false) {
      setMessage(t('cameraPolicy'));
      return;
    }
    runningRef.current = true;
    const generation = ++generationRef.current;
    setDecodingImage(false);
    const isCurrent = () => generationRef.current === generation;
    setRequesting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      if (!isCurrent()) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) {
        stop();
        return;
      }
      video.srcObject = stream;
      await video.play();
      if (!isCurrent()) return;
      setRequesting(false);
      setActive(true);
      let native: BarcodeDetectorLike | undefined;
      const Detector = getDetectorCtor();
      if (Detector) {
        try {
          native = new Detector({ formats: ['qr_code'] });
        } catch {
          // Some implementations expose the API without a usable QR detector.
        }
      }
      if (!canvasRef.current) canvasRef.current = document.createElement('canvas');
      const canvas = canvasRef.current;
      let busy = false;
      timerRef.current = setInterval(async () => {
        if (busy || !isCurrent() || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
        busy = true;
        try {
          let value: string | undefined;
          if (native) {
            try {
              value = (await native.detect(video))[0]?.rawValue?.trim();
            } catch {
              native = undefined;
            }
          }
          if (!native && isCurrent()) {
            const pixels = readPixels(video, video.videoWidth, video.videoHeight, canvas);
            value = pixels
              ? ((await decodeImageData(pixels.data, pixels.width, pixels.height)) ?? undefined)
              : undefined;
          }
          if (value && isCurrent()) {
            stop();
            onDetect(value);
          }
        } catch {
          // A single failed frame is not fatal; keep scanning.
        } finally {
          busy = false;
        }
      }, 300);
    } catch (error) {
      if (!isCurrent()) return;
      stop();
      const name =
        typeof error === 'object' && error !== null && 'name' in error ? error.name : undefined;
      if (name === 'NotFoundError' || name === 'OverconstrainedError') {
        setMessage(t('cameraMissing'));
      } else if (name === 'NotReadableError' || name === 'AbortError') {
        setMessage(t('cameraUnavailable'));
      } else {
        setMessage(t('cameraDenied'));
      }
    }
  }

  async function decodeSelectedImage(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith('image/') || file.size > 10 * 1024 * 1024) {
      setMessage(t('imageInvalid'));
      return;
    }
    const generation = ++generationRef.current;
    setMessage(null);
    setDecodingImage(true);
    let objectUrl: string | null = null;
    try {
      objectUrl = URL.createObjectURL(file);
      const image = new Image();
      image.src = objectUrl;
      await image.decode();
      if (generationRef.current !== generation) return;
      if (!canvasRef.current) canvasRef.current = document.createElement('canvas');
      const pixels = readPixels(image, image.naturalWidth, image.naturalHeight, canvasRef.current);
      const value = pixels ? await decodeImageData(pixels.data, pixels.width, pixels.height) : null;
      if (generationRef.current !== generation) return;
      if (value) onDetect(value);
      else setMessage(t('imageUnreadable'));
    } catch {
      if (generationRef.current === generation) setMessage(t('imageUnreadable'));
    } finally {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      if (generationRef.current === generation) setDecodingImage(false);
    }
  }

  return (
    <div className="space-y-3">
      <video
        ref={videoRef}
        muted
        playsInline
        aria-label={t('viewfinder')}
        className={active ? 'aspect-square w-full rounded-xl bg-black object-cover' : 'hidden'}
      />
      {active || requesting ? (
        <Button
          type="button"
          variant="outline"
          onClick={stop}
          className={large ? 'w-full' : undefined}
        >
          {t('stop')}
        </Button>
      ) : (
        <Button
          type="button"
          onClick={start}
          className={large ? 'h-auto min-h-40 w-full text-2xl font-semibold' : undefined}
        >
          {t(large ? 'scanLarge' : 'scan')}
        </Button>
      )}
      {allowImageUpload && !active && !requesting && (
        <div className="space-y-2">
          <label className="inline-flex cursor-pointer items-center justify-center rounded-md border border-neutral-300 px-4 py-2 text-sm font-medium text-neutral-800 hover:bg-neutral-50">
            {t(decodingImage ? 'imageReading' : 'imageChoose')}
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              aria-label={t('imageChoose')}
              disabled={decodingImage}
              onChange={(event) => {
                void decodeSelectedImage(event.currentTarget.files?.[0]);
                event.currentTarget.value = '';
              }}
            />
          </label>
          <p className="text-xs text-neutral-600">{t('imageLocalOnly')}</p>
        </div>
      )}
      {(active || requesting) && (
        <p role="status" className="text-sm">
          {t(requesting ? 'cameraRequesting' : 'scanning')}
        </p>
      )}
      {message && (
        <p role="alert" className="text-sm">
          {message}
        </p>
      )}
    </div>
  );
}
