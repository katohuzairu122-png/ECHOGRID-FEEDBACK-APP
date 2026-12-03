/**
 * CCP-OD-03 (Owner ruling 2026-12-03): wallet adapter completion, native-first. PURE or synthetic: nothing is signed with a real certificate, no Apple/Google account is
 * used and nothing is sent to a provider. Live activation is deferred and needs separate approval (CCP-OD-05 records it per provider).
 *
 * The native Tentaship wallet is the primary experience and is always available. Apple and Google Wallet are offered only when the caller states that the provider's
 * live activation has been approved; the default is that neither is.
 */
import { sha256Hex } from '../assets/asset-store';
import { prepareApplePass, prepareGoogleObject, validateGoogleConfig, WalletConfigError, type AppleWalletConfig, type GoogleWalletConfig, type PreparedPass } from './provider-adapters';
import type { WalletPassDescriptor } from './wallet-pass';

export const WALLET_PROVIDER_PRIORITY = ['tentaship_native', 'apple', 'google'] as const;
export type WalletProviderId = (typeof WALLET_PROVIDER_PRIORITY)[number];

/** Native first, always. External providers only when explicitly approved live; unapproved (the default) yields the native wallet alone. */
export function availableWalletProviders(approvedLive: { apple?: boolean; google?: boolean } = {}): readonly WalletProviderId[] {
  return WALLET_PROVIDER_PRIORITY.filter((p) => p === 'tentaship_native' || (p === 'apple' && approvedLive.apple === true) || (p === 'google' && approvedLive.google === true));
}

/** Fields a pass update can change. Everything else (serial, barcode token, organisation) is identity and may not change. */
const UPDATABLE = ['points', 'tier', 'balance', 'holder', 'terms', 'colors'] as const;
export type UpdatableField = (typeof UPDATABLE)[number];

export function changedFields(prev: WalletPassDescriptor, next: WalletPassDescriptor): UpdatableField[] {
  if (prev.serial !== next.serial) throw new WalletConfigError('serial');
  if (prev.barcode.token !== next.barcode.token || prev.organizationName !== next.organizationName) throw new WalletConfigError('identity');
  const sec = (p: WalletPassDescriptor, k: 'tier' | 'balance'): string | undefined => p.secondary.find((s) => s.label === k)?.value;
  const out: UpdatableField[] = [];
  if (prev.primary.value !== next.primary.value) out.push('points');
  if (sec(prev, 'tier') !== sec(next, 'tier')) out.push('tier');
  if (sec(prev, 'balance') !== sec(next, 'balance')) out.push('balance');
  if (prev.holder !== next.holder) out.push('holder');
  if (prev.terms !== next.terms) out.push('terms');
  if (prev.colors.background !== next.colors.background || prev.colors.text !== next.colors.text) out.push('colors');
  return out;
}

export interface GooglePatch { provider: 'google'; id: string; updateMask: string[]; payload: Record<string, unknown>; noChange: boolean; signing: PreparedPass['signing'] }

/** A Google Wallet object PATCH carrying only what changed (`updateMask`). An unchanged pass yields `noChange` and an empty mask: nothing is sent. */
export function prepareGoogleObjectPatch(prev: WalletPassDescriptor, next: WalletPassDescriptor, config: GoogleWalletConfig): GooglePatch {
  const fields = changedFields(prev, next);
  const full = prepareGoogleObject(next, config);
  const p = full.payload;
  const mask: string[] = [];
  const payload: Record<string, unknown> = {};
  const take = (k: string): void => { mask.push(k); payload[k] = p[k]; };
  if (fields.includes('holder')) take('header');
  if (fields.includes('colors')) take('hexBackgroundColor');
  if (fields.some((f) => f === 'points' || f === 'tier' || f === 'balance')) take('textModulesData');
  return { provider: 'google', id: p.id as string, updateMask: mask, payload, noChange: mask.length === 0, signing: full.signing };
}

/** Apple re-fetches the whole pass when it changes, so an update is the re-prepared pass, and only when something actually changed. */
export function prepareApplePassUpdate(prev: WalletPassDescriptor, next: WalletPassDescriptor, config: AppleWalletConfig): { noChange: boolean; changed: UpdatableField[]; pass: PreparedPass } {
  const changed = changedFields(prev, next);
  return { noChange: changed.length === 0, changed, pass: prepareApplePass(next, config) };
}

export interface GoogleClassInput { programmeName: string; issuerName: string; backgroundColor: string; logoUrl: string }

/** The Google loyalty class (the template every object of a programme points at). The logo must be an https URL; nothing is submitted for review here. */
export function prepareGoogleLoyaltyClass(config: GoogleWalletConfig, input: GoogleClassInput): { provider: 'google'; payload: Record<string, unknown> } {
  const c = validateGoogleConfig(config);
  if (!/^#[0-9a-f]{6}$/.test(input.backgroundColor)) throw new WalletConfigError('backgroundColor');
  if (!/^https:\/\/[^\s/]+\/[^\s]*$/.test(input.logoUrl) || input.logoUrl.length > 2000) throw new WalletConfigError('logoUrl');
  for (const [k, v, max] of [['programmeName', input.programmeName, 40], ['issuerName', input.issuerName, 60]] as const) {
    const t = v.trim();
    if (!t || t.length > max || [...t].some((ch) => ch.codePointAt(0)! < 0x20)) throw new WalletConfigError(k);
  }
  return { provider: 'google', payload: {
    id: `${c.issuerId}.${c.classSuffix}`, issuerName: input.issuerName.trim(), programName: input.programmeName.trim(), hexBackgroundColor: input.backgroundColor,
    programLogo: { sourceUri: { uri: input.logoUrl } }, reviewStatus: 'UNDER_REVIEW',
  } };
}

/**
 * The Apple pass package manifest: SHA-1 of every file, as the format requires (an integrity listing, not a security control). `pass.json` must be present and no
 * path may escape the package. The manifest is what a real signer would sign; nothing here signs it.
 */
export async function prepareAppleManifest(files: Readonly<Record<string, Uint8Array>>): Promise<Record<string, string>> {
  const names = Object.keys(files);
  if (!names.includes('pass.json')) throw new WalletConfigError('pass.json');
  const out: Record<string, string> = {};
  for (const name of names.sort()) {
    if (name.startsWith('/') || name.split('/').includes('..') || name === 'manifest.json' || name === 'signature' || /[\\\u0000-\u001f]/.test(name)) throw new WalletConfigError('path');
    const digest = await crypto.subtle.digest('SHA-1', files[name]! as unknown as ArrayBuffer);
    out[name] = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  return out;
}

/** The checksum of the exact payload a signer would be asked to sign, for audit; contains no secret. */
export const payloadFingerprint = async (prepared: PreparedPass): Promise<string> => (await sha256Hex(new TextEncoder().encode(JSON.stringify(prepared.payload)))).slice(0, 16);
