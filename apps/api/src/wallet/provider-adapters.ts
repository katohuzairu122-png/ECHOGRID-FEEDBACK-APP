/**
 * CONT-20 (CCP-D13): Apple Wallet and Google Wallet adapter FOUNDATIONS, built on the neutral `WalletPassDescriptor`. Everything here is pure or synthetic:
 * configuration is validated, issuance/update/revocation payloads are PREPARED, and signing goes through a `PassSigner`. Only `SyntheticPassSigner` ships: it
 * marks every result unsigned. No developer membership, certificate or Google issuer account is registered or used, no pass is signed for production and nothing is
 * sent to a provider.
 *
 * Credential isolation: a configuration holds only a REFERENCE NAME for the secret it will need (`certificateRef`, `serviceAccountRef`), never the secret. That
 * name never appears in a prepared payload, so a payload can be logged, stored or shown without leaking where a credential lives.
 */
import { sha256Hex } from '../assets/asset-store';
import type { WalletPassDescriptor, WalletProvider } from './wallet-pass';

export class WalletConfigError extends Error {
  constructor(public readonly field: string) { super(`invalid wallet configuration: ${field}`); }
}

const REF = /^[A-Z][A-Z0-9_]{2,63}$/;
const HEX = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/;
const rgb = (hex: string): string => { const m = HEX.exec(hex); if (!m) throw new WalletConfigError('color'); return `rgb(${parseInt(m[1]!, 16)}, ${parseInt(m[2]!, 16)}, ${parseInt(m[3]!, 16)})`; };

export interface AppleWalletConfig { passTypeIdentifier: string; teamIdentifier: string; certificateRef: string }
export interface GoogleWalletConfig { issuerId: string; classSuffix: string; serviceAccountRef: string }

export function validateAppleConfig(c: AppleWalletConfig): AppleWalletConfig {
  if (!/^pass\.[A-Za-z0-9.-]{3,120}$/.test(c.passTypeIdentifier)) throw new WalletConfigError('passTypeIdentifier');
  if (!/^[A-Z0-9]{10}$/.test(c.teamIdentifier)) throw new WalletConfigError('teamIdentifier');
  if (!REF.test(c.certificateRef)) throw new WalletConfigError('certificateRef');
  return c;
}
export function validateGoogleConfig(c: GoogleWalletConfig): GoogleWalletConfig {
  if (!/^\d{8,19}$/.test(c.issuerId)) throw new WalletConfigError('issuerId');
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(c.classSuffix)) throw new WalletConfigError('classSuffix');
  if (!REF.test(c.serviceAccountRef)) throw new WalletConfigError('serviceAccountRef');
  return c;
}

export interface PreparedPass { provider: 'apple' | 'google'; payload: Record<string, unknown>; signing: { status: 'unsigned'; credentialRef: string } }

export function prepareApplePass(pass: WalletPassDescriptor, config: AppleWalletConfig, options: { voided?: boolean } = {}): PreparedPass {
  const c = validateAppleConfig(config);
  return {
    provider: 'apple',
    signing: { status: 'unsigned', credentialRef: c.certificateRef },
    payload: {
      formatVersion: 1,
      passTypeIdentifier: c.passTypeIdentifier,
      teamIdentifier: c.teamIdentifier,
      serialNumber: pass.serial,
      organizationName: pass.organizationName,
      description: pass.description,
      backgroundColor: rgb(pass.colors.background),
      foregroundColor: rgb(pass.colors.text),
      ...(options.voided ? { voided: true } : {}),
      storeCard: {
        primaryFields: [{ key: 'points', label: 'POINTS', value: pass.primary.value }],
        secondaryFields: pass.secondary.map((s) => ({ key: s.label, label: s.label.toUpperCase(), value: s.value })),
        auxiliaryFields: [{ key: 'holder', label: 'MEMBER', value: pass.holder }],
        backFields: pass.terms ? [{ key: 'terms', label: 'TERMS', value: pass.terms }] : [],
      },
      barcodes: [{ format: 'PKBarcodeFormatQR', message: pass.barcode.token, messageEncoding: 'iso-8859-1' }],
    },
  };
}

export function prepareGoogleObject(pass: WalletPassDescriptor, config: GoogleWalletConfig, options: { state?: 'ACTIVE' | 'INACTIVE' } = {}): PreparedPass {
  const c = validateGoogleConfig(config);
  return {
    provider: 'google',
    signing: { status: 'unsigned', credentialRef: c.serviceAccountRef },
    payload: {
      id: `${c.issuerId}.${pass.serial}`,
      classId: `${c.issuerId}.${c.classSuffix}`,
      state: options.state ?? 'ACTIVE',
      cardTitle: { defaultValue: { language: 'en', value: pass.organizationName } },
      header: { defaultValue: { language: 'en', value: pass.holder } },
      subheader: { defaultValue: { language: 'en', value: pass.description } },
      hexBackgroundColor: pass.colors.background,
      barcode: { type: 'QR_CODE', value: pass.barcode.token },
      textModulesData: [{ id: 'points', header: 'POINTS', body: String(pass.primary.value) }, ...pass.secondary.map((s) => ({ id: s.label, header: s.label.toUpperCase(), body: s.value }))],
    },
  };
}

/** The prepared payload for taking a pass out of circulation. Apple marks it `voided`; Google sets the object INACTIVE. */
export const prepareAppleRevocation = (pass: WalletPassDescriptor, config: AppleWalletConfig) => prepareApplePass(pass, config, { voided: true });
export const prepareGoogleRevocation = (pass: WalletPassDescriptor, config: GoogleWalletConfig) => prepareGoogleObject(pass, config, { state: 'INACTIVE' });

export interface PassSigner { sign(prepared: PreparedPass): Promise<{ signature: string; synthetic: boolean }> }
/** Produces a deterministic marker that cannot be mistaken for, or used as, a real signature. */
export class SyntheticPassSigner implements PassSigner {
  async sign(prepared: PreparedPass) {
    const digest = await sha256Hex(new TextEncoder().encode(JSON.stringify(prepared.payload)));
    return { signature: `synthetic-unsigned:${digest.slice(0, 16)}`, synthetic: true };
  }
}

/** Synthetic provider that goes through the real preparation and signer seams but only records. */
export class SyntheticAppleWalletProvider implements WalletProvider {
  readonly name = 'synthetic-apple';
  readonly issued = new Map<string, { prepared: PreparedPass; signature: string }>();
  constructor(private readonly config: AppleWalletConfig, private readonly signer: PassSigner = new SyntheticPassSigner()) { validateAppleConfig(config); }
  async publish(pass: WalletPassDescriptor) {
    const prepared = prepareApplePass(pass, this.config);
    this.issued.set(pass.serial, { prepared, signature: (await this.signer.sign(prepared)).signature });
    return { location: `synthetic://apple-wallet/${pass.serial}` };
  }
  async revoke(serial: string) { return this.issued.delete(serial); }
}
export class SyntheticGoogleWalletProvider implements WalletProvider {
  readonly name = 'synthetic-google';
  readonly issued = new Map<string, { prepared: PreparedPass; signature: string }>();
  constructor(private readonly config: GoogleWalletConfig, private readonly signer: PassSigner = new SyntheticPassSigner()) { validateGoogleConfig(config); }
  async publish(pass: WalletPassDescriptor) {
    const prepared = prepareGoogleObject(pass, this.config);
    this.issued.set(pass.serial, { prepared, signature: (await this.signer.sign(prepared)).signature });
    return { location: `synthetic://google-wallet/${pass.serial}` };
  }
  async revoke(serial: string) { return this.issued.delete(serial); }
}
