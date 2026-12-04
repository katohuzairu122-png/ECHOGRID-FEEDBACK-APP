/**
 * Public help channels and social handles. Nothing is invented: a channel appears only when the Owner has configured
 * its URL (environment variable) AND the URL is https on that channel's own host. Unset or invalid = not shown.
 */
export interface SupportChannel {
  key: SupportChannelKey;
  label: string;
  href: string;
}

const CHANNELS = [
  { key: 'whatsapp', env: 'SUPPORT_WHATSAPP_URL', label: 'WhatsApp', hosts: ['wa.me', 'api.whatsapp.com', 'whatsapp.com', 'chat.whatsapp.com'] },
  { key: 'telegram', env: 'SUPPORT_TELEGRAM_URL', label: 'Telegram', hosts: ['t.me', 'telegram.me'] },
  { key: 'facebook', env: 'SUPPORT_FACEBOOK_URL', label: 'Facebook', hosts: ['facebook.com', 'fb.com'] },
  { key: 'instagram', env: 'SUPPORT_INSTAGRAM_URL', label: 'Instagram', hosts: ['instagram.com'] },
  { key: 'x', env: 'SUPPORT_X_URL', label: 'X', hosts: ['x.com', 'twitter.com'] },
  { key: 'linkedin', env: 'SUPPORT_LINKEDIN_URL', label: 'LinkedIn', hosts: ['linkedin.com'] },
  { key: 'tiktok', env: 'SUPPORT_TIKTOK_URL', label: 'TikTok', hosts: ['tiktok.com'] },
  { key: 'youtube', env: 'SUPPORT_YOUTUBE_URL', label: 'YouTube', hosts: ['youtube.com', 'youtu.be'] },
] as const;

export type SupportChannelKey = (typeof CHANNELS)[number]['key'];

function allowed(raw: string | undefined, hosts: readonly string[]): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    const host = url.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
    return hosts.some((h) => host === h || host.endsWith(`.${h}`)) ? url.toString() : null;
  } catch {
    return null;
  }
}

export function getSupportChannels(env: Record<string, string | undefined> = process.env): SupportChannel[] {
  return CHANNELS.flatMap((c) => {
    const href = allowed(env[c.env], c.hosts);
    return href ? [{ key: c.key, label: c.label, href }] : [];
  });
}

export interface SupportChannelSlot {
  key: SupportChannelKey;
  label: string;
  /** Validated https URL, or null while the Owner has not supplied this handle yet (rendered as a non-link placeholder). */
  href: string | null;
}

/** Every channel in a fixed order: configured ones carry a link, the rest are placeholders (never a fake or guessed URL). */
export function listSupportChannelSlots(env: Record<string, string | undefined> = process.env): SupportChannelSlot[] {
  return CHANNELS.map((c) => ({ key: c.key, label: c.label, href: allowed(env[c.env], c.hosts) }));
}
