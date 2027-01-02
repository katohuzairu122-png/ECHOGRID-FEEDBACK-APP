import { ImageResponse } from 'next/og';
import { PwaIconMark } from '@/lib/pwa-icon-mark';
import { isStagingEnvironment } from '@/lib/environment-label';

export const size = { width: 180, height: 180 };
export const contentType = 'image/png';

export default function AppleIcon() {
  return new ImageResponse(<PwaIconMark canvasSize={180} apple staging={isStagingEnvironment()} />, size);
}
