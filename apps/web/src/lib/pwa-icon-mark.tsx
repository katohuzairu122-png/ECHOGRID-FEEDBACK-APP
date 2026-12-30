import { BrandMarkSvg } from '@/components/brand/brand-mark-svg';

export const PWA_ICON_BACKGROUND = '#031824';

/** Install artwork: the approved Tentaship mark on the approved navy (#031824), full-bleed and opaque so no OS substitutes its own
 * (green or white) backing plate. The mark sits inside the 80% maskable safe zone, so the same image serves "any" and "maskable". */
export function PwaIconMark({ canvasSize, apple = false }: { canvasSize: number; apple?: boolean }) {
  const markSize = Math.round(canvasSize * (apple ? 2 / 3 : 0.6));
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: PWA_ICON_BACKGROUND }}>
      <BrandMarkSvg size={markSize} gradientId="tentaship-install-mark" raster />
    </div>
  );
}
