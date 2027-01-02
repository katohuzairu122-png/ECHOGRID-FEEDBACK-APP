import { BrandMarkSvg } from '@/components/brand/brand-mark-svg';

export const PWA_ICON_BACKGROUND = '#031824';

/** Install artwork: the approved Tentaship mark on the approved navy (#031824), full-bleed and opaque so no OS substitutes its own
 * (green or white) backing plate. The mark sits inside the 80% maskable safe zone, so the same image serves "any" and "maskable". */
export function PwaIconMark({ canvasSize, apple = false, staging = false }: { canvasSize: number; apple?: boolean; staging?: boolean }) {
  const markSize = Math.round(canvasSize * (apple ? 2 / 3 : 0.6));
  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: PWA_ICON_BACKGROUND }}>
      <BrandMarkSvg size={markSize} gradientId="tentaship-install-mark" raster />
      {staging && (
        // ENV-LABEL-01: amber STAGING band across the bottom of the icon (overlay only; the mark itself is unchanged).
        <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: '22%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f59e0b', color: '#1f1300', fontSize: Math.round(canvasSize * 0.13), fontWeight: 800, letterSpacing: 1 }}>
          STAGING
        </div>
      )}
    </div>
  );
}
