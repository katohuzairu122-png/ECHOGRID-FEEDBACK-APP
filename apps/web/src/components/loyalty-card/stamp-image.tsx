'use client';
import { useState, type ReactNode } from 'react';

/**
 * A custom stamp picture (earned or unearned). Purely presentational: it decides nothing about which stamps are earned. If the image
 * fails to load (removed, unavailable storage, bad file) the stamp falls back to the design's icon/colour rendering.
 */
export function StampImage({ src, fallback }: { src: string; fallback: ReactNode }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <>{fallback}</>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" className="h-full w-full object-contain" loading="lazy" onError={() => setFailed(true)} data-testid="stamp-image" />;
}
