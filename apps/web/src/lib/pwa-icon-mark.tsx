import { BrandMarkSvg } from '@/components/brand/brand-mark-svg';

/** Use transparent install artwork unless an OS requires an opaque backing.
 * The mark remains centered within its existing install safe zone. */
export function PwaIconMark({ canvasSize, apple = false }: { canvasSize: number; apple?: boolean }) {
  const markSize = Math.round(canvasSize * (apple ? 2 / 3 : 0.6));
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: apple ? '#031824' : 'transparent' }}>
      <BrandMarkSvg size={markSize} gradientId="tentaship-install-mark" raster />
    </div>
  );
}
