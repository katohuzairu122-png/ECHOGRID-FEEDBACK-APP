import { ImageResponse } from 'next/og';
import { PwaIconMark } from '@/lib/pwa-icon-mark';
import { isStagingEnvironment } from '@/lib/environment-label';

/** 512x512 counterpart to pwa-icon-192 -- see that file's doc comment. */
export async function GET() {
  return new ImageResponse(<PwaIconMark canvasSize={512} staging={isStagingEnvironment()} />, { width: 512, height: 512 });
}
