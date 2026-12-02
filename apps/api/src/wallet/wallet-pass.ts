/**
 * CONT-10: provider-independent digital wallet pass. PURE: no clock, network, randomness, environment or database. It builds a neutral pass
 * DESCRIPTOR from already-validated inputs; turning a descriptor into an Apple or Google pass needs provider certificates/credentials and is a
 * separate, Owner-authorised binding that is NOT bound here. Nothing is signed, issued or sent; `SyntheticWalletProvider` records descriptors in
 * memory only.
 *
 * Privacy rules enforced here: only a display name, tier name and balance figures are carried; no phone, email or address; the barcode value is an
 * OPAQUE token supplied by the existing QR verifier (this module never creates or interprets it); text is length-bounded and control characters are
 * refused. Money-like values are exact decimal text (thousandths), points are whole numbers.
 */
export const WALLET_SCHEMA_VERSION = 1;
const HEX = /^#[0-9a-f]{6}$/;
const TOKEN = /^[A-Za-z0-9_.~-]{16,512}$/;
const SERIAL = /^[A-Za-z0-9_-]{8,64}$/;
const DECIMAL = /^\d{1,12}(\.\d{1,3})?$/;
const hasBadChar = (t: string): boolean => [...t].some((ch) => { const c = ch.codePointAt(0)!; return c < 0x20 || c === 0x7f || ch === '<' || ch === '>'; });

export interface WalletPassInput {
  /** Opaque, stable reference of the loyalty account (never a phone, email or name). */
  serial: string;
  businessName: string;
  programmeName: string;
  holderDisplayName: string;
  tierName?: string | undefined;
  points: number;
  /** Optional exact decimal text in the business currency (for example a store-credit balance). */
  balanceText?: string | undefined;
  backgroundColor: string;
  textColor: string;
  /** Opaque QR token from the existing verifier. */
  barcodeToken: string;
  termsText?: string | undefined;
}

export interface WalletPassDescriptor {
  schemaVersion: number;
  serial: string;
  organizationName: string;
  description: string;
  colors: { background: string; text: string };
  primary: { label: 'points'; value: number };
  secondary: { label: 'tier' | 'balance'; value: string }[];
  holder: string;
  barcode: { format: 'qr'; token: string };
  terms: string;
}

export class WalletPassError extends Error {
  constructor(public readonly field: string) { super(`invalid ${field}`); }
}

const text = (field: string, v: string, max: number): string => {
  const t = v.trim();
  if (t.length === 0 || t.length > max || hasBadChar(t)) throw new WalletPassError(field);
  return t;
};

export function buildWalletPass(input: WalletPassInput): WalletPassDescriptor {
  if (!SERIAL.test(input.serial)) throw new WalletPassError('serial');
  if (!TOKEN.test(input.barcodeToken)) throw new WalletPassError('barcodeToken');
  if (!HEX.test(input.backgroundColor)) throw new WalletPassError('backgroundColor');
  if (!HEX.test(input.textColor)) throw new WalletPassError('textColor');
  if (!Number.isSafeInteger(input.points) || input.points < 0) throw new WalletPassError('points');
  const secondary: WalletPassDescriptor['secondary'] = [];
  if (input.tierName !== undefined) secondary.push({ label: 'tier', value: text('tierName', input.tierName, 40) });
  if (input.balanceText !== undefined) {
    if (!DECIMAL.test(input.balanceText)) throw new WalletPassError('balanceText');
    secondary.push({ label: 'balance', value: input.balanceText });
  }
  return {
    schemaVersion: WALLET_SCHEMA_VERSION,
    serial: input.serial,
    organizationName: text('businessName', input.businessName, 60),
    description: text('programmeName', input.programmeName, 40),
    colors: { background: input.backgroundColor, text: input.textColor },
    primary: { label: 'points', value: input.points },
    secondary,
    holder: text('holderDisplayName', input.holderDisplayName, 60),
    barcode: { format: 'qr', token: input.barcodeToken },
    terms: input.termsText === undefined ? '' : text('termsText', input.termsText, 600),
  };
}

/** What any real provider adapter (Apple, Google, other) must implement. The result is an opaque location, never the descriptor itself. */
export interface WalletProvider {
  readonly name: string;
  publish(pass: WalletPassDescriptor): Promise<{ location: string }>;
  revoke(serial: string): Promise<boolean>;
}

/** Records descriptors in memory; contacts nothing and issues nothing real. */
export class SyntheticWalletProvider implements WalletProvider {
  readonly name = 'synthetic';
  readonly published = new Map<string, WalletPassDescriptor>();
  async publish(pass: WalletPassDescriptor): Promise<{ location: string }> {
    this.published.set(pass.serial, pass);
    return { location: `synthetic://wallet/${pass.serial}` };
  }
  async revoke(serial: string): Promise<boolean> { return this.published.delete(serial); }
}
