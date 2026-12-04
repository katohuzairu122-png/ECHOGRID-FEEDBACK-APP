import { describe, expect, it } from 'vitest';
import { getSupportChannels, listSupportChannelSlots } from './support-channels';

describe('getSupportChannels', () => {
  it('shows nothing when nothing is configured', () => {
    expect(getSupportChannels({})).toEqual([]);
  });
  it('shows only configured https channels on their own host', () => {
    const r = getSupportChannels({
      SUPPORT_WHATSAPP_URL: 'https://wa.me/256700000000',
      SUPPORT_TELEGRAM_URL: 'https://t.me/tentaship',
      SUPPORT_INSTAGRAM_URL: 'https://www.instagram.com/tentaship',
    });
    expect(r.map((c) => c.key)).toEqual(['whatsapp', 'telegram', 'instagram']);
  });
  it('rejects http, credentials, javascript: and a foreign host', () => {
    expect(
      getSupportChannels({
        SUPPORT_WHATSAPP_URL: 'http://wa.me/1',
        SUPPORT_TELEGRAM_URL: 'javascript:alert(1)',
        SUPPORT_FACEBOOK_URL: 'https://evil.example/facebook.com',
        SUPPORT_X_URL: 'https://user:pw@x.com/a',
        SUPPORT_TIKTOK_URL: 'https://faketiktok.com/a',
      }),
    ).toEqual([]);
  });
  it('lists every channel; unconfigured ones are link-less placeholders', () => {
    const slots = listSupportChannelSlots({ SUPPORT_TELEGRAM_URL: 'https://t.me/tentaship', SUPPORT_X_URL: 'http://x.com/a' });
    expect(slots).toHaveLength(8);
    expect(slots.find((s) => s.key === 'telegram')?.href).toBe('https://t.me/tentaship');
    expect(slots.filter((s) => s.href === null)).toHaveLength(7);
  });
});
