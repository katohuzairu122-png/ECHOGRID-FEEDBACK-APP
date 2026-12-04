import 'server-only';

/**
 * Public image URL for a registry asset id. No object storage is bound yet, so by default this returns null and every profile shows its fallback
 * presentation (generated cover, initial badge). When the Owner authorizes a storage provider, set PUBLIC_MEDIA_BASE_URL (https) to its public
 * origin and images start to appear with no other change. The id is a UUID validated here, never a path from user input.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function publicMediaUrl(assetId: string | null | undefined, base: string | undefined = process.env.PUBLIC_MEDIA_BASE_URL): string | null {
  if (!assetId || !UUID.test(assetId) || !base) return null;
  try {
    const url = new URL(base);
    if (url.protocol !== 'https:') return null;
    return `${url.origin}${url.pathname.replace(/\/$/, '')}/${assetId.toLowerCase()}`;
  } catch {
    return null;
  }
}
