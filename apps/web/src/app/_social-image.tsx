import { BrandMarkSvg } from '@/components/brand/brand-mark-svg';

/**
 * Shared JSX for opengraph-image.tsx and twitter-image.tsx -- both are
 * 1200x630 renders of the same lockup, so the markup lives once here.
 * Deliberately does NOT fetch Poppins as a custom satori font (the
 * documented risk: Cloudflare Workers edge + network font-fetch
 * reliability for a route that must never hard-fail) -- uses
 * ImageResponse's built-in fallback font instead.
 */
export function socialImageContent() {
  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 24,
        background: '#0f172a',
      }}
    >
      <BrandMarkSvg size={96} gradientId="tentaship-social-mark" raster />
      <div style={{ display: 'flex', fontSize: 76, fontWeight: 700 }}>
        <span style={{ color: '#ffffff' }}>Tenta</span>
        <span style={{ color: '#34d399' }}>ship</span>
      </div>
      <div style={{ display: 'flex', fontSize: 28, color: '#cbd5e1' }}>One account. Every loyalty.</div>
      <div style={{ display: 'flex', fontSize: 20, color: '#94a3b8' }}>An INFINICUS Company</div>
    </div>
  );
}
