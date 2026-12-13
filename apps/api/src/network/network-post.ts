import { isBusinessPostCategory, validateOfficialContent } from '@echo-grid-feedback/shared-types';
import {
  NETWORK_LOCALES, NETWORK_MAX_BODY_CHARS, NETWORK_OFFICIAL_MAX_BODY_CHARS, NETWORK_REASON_CODES,
  type NetworkReasonCode,
} from '../db/schema/network-posts';

/**
 * NETWORK-01 content rules (NETWORK-00 content model sections 2 and 9). Deterministic validation only: nothing here
 * approves or rejects content by itself. Plain text; one optional https link; no markup, mentions or hashtags;
 * no obvious personal data.
 */
export type NetworkContentInput = { title?: string | null | undefined; category?: string | null | undefined; body: string; linkUrl?: string | null | undefined; contentLocale: string; imageAssetId?: string | null | undefined };
export type NetworkContent = { title?: string | null; category?: string | null; body: string; linkUrl: string | null; contentLocale: (typeof NETWORK_LOCALES)[number]; imageAssetId?: string | null };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class NetworkContentError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = 'NetworkContentError';
  }
}

// Matching control characters is the point of this rule.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const PHONE = /(?:\+?\d[\s().-]?){7,}/;
const MENTION_OR_HASHTAG = /(^|\s)[#@][\p{L}\p{N}_]/u;

export function normalizeNetworkContent(input: NetworkContentInput, mode: { official?: boolean } = {}): NetworkContent {
  const official = mode.official === true;
  const body = input.body.normalize('NFC').trim();
  const length = [...body].length;
  const max = official ? NETWORK_OFFICIAL_MAX_BODY_CHARS : NETWORK_MAX_BODY_CHARS;
  if (length < 1 || length > max) {
    throw new NetworkContentError('body_length', `A post must be 1 to ${max} characters.`);
  }
  if (/[<>]/.test(body) && !official) {
    throw new NetworkContentError('body_characters', 'Posts are plain text: no markup or control characters.');
  }
  if (CONTROL.test(body)) {
    throw new NetworkContentError('body_characters', 'Posts are plain text: no markup or control characters.');
  }
  if (MENTION_OR_HASHTAG.test(body) && !official) {
    throw new NetworkContentError('body_mentions', 'Mentions and hashtags are not supported.');
  }
  if (!official && (EMAIL.test(body) || PHONE.test(body))) {
    throw new NetworkContentError('personal_data', 'A post may not contain an email address or phone number.');
  }
  if (!(NETWORK_LOCALES as readonly string[]).includes(input.contentLocale)) {
    throw new NetworkContentError('locale', 'Unsupported content language.');
  }
  let linkUrl: string | null = null;
  if (input.linkUrl !== undefined && input.linkUrl !== null && input.linkUrl.trim() !== '') {
    linkUrl = normalizeHttpsLink(input.linkUrl);
  }
  let imageAssetId: string | null = null;
  if (input.imageAssetId !== undefined && input.imageAssetId !== null) {
    if (!UUID.test(input.imageAssetId)) throw new NetworkContentError('image_invalid', 'The image reference is not valid.');
    imageAssetId = input.imageAssetId.toLowerCase();
  }
  return { body, linkUrl, contentLocale: input.contentLocale as NetworkContent['contentLocale'], imageAssetId };
}

/**
 * MEDIA-01: OFFICIAL post content (title, 4,000 characters, hashtags, controlled mentions, the closed formatting subset and links in the text) is validated by
 * the SAME shared module the editor preview and the Feed renderer use. Business and customer posts keep `normalizeNetworkContent` above.
 */
export function normalizeOfficialContent(input: NetworkContentInput): NetworkContent {
  const { problems } = validateOfficialContent({ title: input.title, body: input.body, contentLocale: input.contentLocale }, NETWORK_LOCALES);
  const first = problems[0];
  if (first) throw new NetworkContentError(first.code, `Official content rule failed: ${first.code}.`);
  const base = normalizeNetworkContent({ ...input, body: input.body, linkUrl: input.linkUrl }, { official: true });
  const title = input.title?.normalize('NFC').trim() ?? '';
  return { ...base, title: title === '' ? null : title };
}

/**
 * MEDIA-02F: BUSINESS post content uses the same shared parser and limits as the editor preview and the Feed renderer (hashtags,
 * the closed formatting subset; the length stays at the screening policy's 2,000 characters until the Owner approves a different value, D5, links in the text). A business post may NOT mention other accounts (a mention is a correction, as for customers),
 * and the shared personal-data rule applies. Business posts carry no title.
 */
export function normalizeBusinessContent(input: NetworkContentInput): NetworkContent {
  const rawTitle = input.title?.normalize('NFC').trim() ?? '';
  const { problems, parsed } = validateOfficialContent({ title: rawTitle === '' ? null : rawTitle, body: input.body, contentLocale: input.contentLocale }, NETWORK_LOCALES);
  const first = problems[0];
  if (first) throw new NetworkContentError(first.code, `Business content rule failed: ${first.code}.`);
  if ([...input.body.normalize('NFC').trim()].length > NETWORK_MAX_BODY_CHARS) {
    throw new NetworkContentError('body_length', `A post must be 1 to ${NETWORK_MAX_BODY_CHARS} characters.`);
  }
  if (parsed.mentions.length > 0 || /(^|\s)@[\p{L}\p{N}_]/u.test(input.body)) {
    throw new NetworkContentError('mention_not_allowed', 'Business posts cannot mention other accounts.');
  }
  if (/@/.test(rawTitle)) throw new NetworkContentError('mention_not_allowed', 'Business posts cannot mention other accounts.');
  let category: string | null = null;
  if (input.category !== undefined && input.category !== null && input.category !== '') {
    if (!isBusinessPostCategory(input.category)) throw new NetworkContentError('category_invalid', 'Choose one of the listed categories.');
    category = input.category;
  }
  const base = normalizeNetworkContent({ ...input, title: null, category: null }, { official: true });
  return { ...base, title: rawTitle === '' ? null : rawTitle, category };
}

/** https only, parseable, no credentials, bounded length. The normalized href is what is stored and shown. */
export function normalizeHttpsLink(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new NetworkContentError('link_invalid', 'The link is not a valid URL.');
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '' || url.hostname === '') {
    throw new NetworkContentError('link_invalid', 'Only https links without credentials are allowed.');
  }
  const href = url.href;
  if (href.length > 2048 || /[\s<>"]/.test(href)) {
    throw new NetworkContentError('link_invalid', 'The link is too long or contains unsafe characters.');
  }
  return href;
}

/** SHA-256 over the canonical text, so "approved" always equals "shown" (NT-01). */
export async function computeContentDigest(content: NetworkContent): Promise<string> {
  // The image id is appended ONLY when present, so every existing text-only digest stays valid; an attached image is bound to the approval.
  const canonical = `${content.body}\n${content.linkUrl ?? ''}\n${content.contentLocale}${content.imageAssetId ? `\n${content.imageAssetId}` : ''}${content.title ? `\n\u0001title:${content.title}` : ''}${content.category ? `\n\u0002category:${content.category}` : ''}`.normalize('NFC');
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** 22 base64url characters (128 random bits): the only public identifier of a post. */
export function newNetworkHandle(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function isNetworkReasonCode(value: unknown): value is NetworkReasonCode {
  return typeof value === 'string' && (NETWORK_REASON_CODES as readonly string[]).includes(value);
}
