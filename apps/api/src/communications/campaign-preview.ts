/**
 * CCP-FINAL-03: pure message preview. Renders what a recipient would see for a campaign draft, with NO provider call and NO recipient data: the preview is
 * the stored text plus channel facts (length, SMS segments) so the business can check a draft before scheduling. Nothing here sends.
 */
import type { CampaignChannel } from './campaign';

export interface MessagePreview {
  channel: CampaignChannel;
  subject: string | null;
  body: string;
  characters: number;
  /** SMS only: GSM-7 text is 160 characters per single segment, 153 per segment when concatenated; any other character forces UCS-2 (70 / 67). */
  smsSegments: number | null;
  encoding: 'gsm7' | 'ucs2' | null;
  synthetic: true;
}

const GSM7 = new Set([...'@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞ ÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà']);

export function previewMessage(channel: CampaignChannel, subject: string | null, body: string): MessagePreview {
  const chars = [...body];
  if (channel !== 'sms') return { channel, subject: channel === 'email' ? subject : null, body, characters: chars.length, smsSegments: null, encoding: null, synthetic: true };
  const gsm = chars.every((c) => GSM7.has(c));
  const single = gsm ? 160 : 70;
  const multi = gsm ? 153 : 67;
  const smsSegments = chars.length === 0 ? 0 : chars.length <= single ? 1 : Math.ceil(chars.length / multi);
  return { channel, subject: null, body, characters: chars.length, smsSegments, encoding: gsm ? 'gsm7' : 'ucs2', synthetic: true };
}
