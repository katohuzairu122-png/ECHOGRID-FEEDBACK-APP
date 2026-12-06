import { BRAND_MARK_DOTS, BRAND_MARK_OUTLINE, BRAND_MARK_RADIUS, BRAND_MARK_STOPS, BRAND_MARK_VIEWBOX } from '@/lib/brand-mark';

type BrandMarkSvgProps = {
  size: number;
  gradientId: string;
  ink?: string | undefined;
  className?: string | undefined;
  /** OG image renderer cannot use SVG paint fallback syntax after url(). */
  raster?: boolean | undefined;
};

/** Vector shared by the interface and raster metadata icon routes. */
export function BrandMarkSvg({ size, gradientId, ink, className, raster }: BrandMarkSvgProps) {
  const stroke = ink ?? `url(#${gradientId})${raster ? '' : ` ${BRAND_MARK_STOPS[1]}`}`;
  return (
    <svg width={size} height={size} viewBox={BRAND_MARK_VIEWBOX} fill="none" className={className} aria-hidden="true">
      {!ink && <defs><linearGradient id={gradientId} x1="4" y1="4" x2="36" y2="32" gradientUnits="userSpaceOnUse">
        <stop offset="0" stopColor={BRAND_MARK_STOPS[0]} />
        <stop offset="1" stopColor={BRAND_MARK_STOPS[1]} />
      </linearGradient></defs>}
      <path d={BRAND_MARK_OUTLINE} stroke={stroke} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      {BRAND_MARK_DOTS.map(([cx, cy, fill]) => <circle key={cx} cx={cx} cy={cy} r={BRAND_MARK_RADIUS} fill={ink ?? fill} />)}
    </svg>
  );
}
