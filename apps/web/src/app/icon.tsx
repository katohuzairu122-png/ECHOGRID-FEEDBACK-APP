import { ImageResponse } from 'next/og';
import { BrandMarkSvg } from '@/components/brand/brand-mark-svg';

export const size = { width: 32, height: 32 };
export const contentType = 'image/png';

export default function Icon() {
  return new ImageResponse(<div style={{ display: 'flex', width: '100%', height: '100%' }}><BrandMarkSvg size={32} gradientId="tentaship-favicon" raster /></div>, size);
}
