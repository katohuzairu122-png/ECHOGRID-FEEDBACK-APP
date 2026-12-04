'use client';
import { useState } from 'react';

/**
 * The business logo on a card. The picture itself is never altered. It sits on a small plate in the card's OTHER theme colour, so a logo whose colour
 * matches the surface it would otherwise sit on (for example an accent-coloured logo on an accent banner, or a card-coloured logo on the card) stays visible.
 * If the image cannot be loaded the logo is simply omitted and the programme name remains.
 */
export function LogoImage({ src, plate, border }: { src: string; plate: string; border: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg p-1" style={{ backgroundColor: plate, boxShadow: `inset 0 0 0 1px ${border}` }} data-testid="card-logo" data-logo-plate="">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" className="h-full w-full object-contain" loading="lazy" onError={() => setFailed(true)} />
    </span>
  );
}
