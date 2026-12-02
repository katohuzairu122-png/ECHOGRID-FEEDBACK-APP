import { describe, expect, it } from 'vitest';
import { buildWalletPass } from './wallet-pass';
import { SyntheticAppleWalletProvider, SyntheticGoogleWalletProvider, SyntheticPassSigner, WalletConfigError, prepareAppleRevocation, prepareApplePass, prepareGoogleObject, prepareGoogleRevocation, validateAppleConfig, validateGoogleConfig, type AppleWalletConfig, type GoogleWalletConfig } from './provider-adapters';

const pass = buildWalletPass({ serial: 'acct_000001', businessName: 'Brew Club', programmeName: 'Coffee stamps', holderDisplayName: 'Sam', tierName: 'Gold', points: 120, balanceText: '12.500', backgroundColor: '#112233', textColor: '#ffffff', barcodeToken: 'tok_0123456789abcdef', termsText: 'One per visit.' });
const apple: AppleWalletConfig = { passTypeIdentifier: 'pass.example.test.loyalty', teamIdentifier: 'ABCDE12345', certificateRef: 'APPLE_PASS_CERT_REF' };
const google: GoogleWalletConfig = { issuerId: '3388000000012345678', classSuffix: 'loyalty_v1', serviceAccountRef: 'GOOGLE_WALLET_SA_REF' };
const bad = (fn: () => unknown) => { try { fn(); return 'ok'; } catch (e) { return e instanceof WalletConfigError ? e.field : 'other'; } };

describe('configuration validation', () => {
  it('accepts well-formed configuration', () => { expect(validateAppleConfig(apple)).toBe(apple); expect(validateGoogleConfig(google)).toBe(google); });
  it('refuses malformed Apple fields', () => {
    expect(bad(() => validateAppleConfig({ ...apple, passTypeIdentifier: 'com.example' }))).toBe('passTypeIdentifier');
    expect(bad(() => validateAppleConfig({ ...apple, teamIdentifier: 'abc' }))).toBe('teamIdentifier');
    expect(bad(() => validateAppleConfig({ ...apple, certificateRef: 'lowercase' }))).toBe('certificateRef');
  });
  it('refuses malformed Google fields', () => {
    expect(bad(() => validateGoogleConfig({ ...google, issuerId: 'abc' }))).toBe('issuerId');
    expect(bad(() => validateGoogleConfig({ ...google, classSuffix: 'bad suffix!' }))).toBe('classSuffix');
    expect(bad(() => validateGoogleConfig({ ...google, serviceAccountRef: '-----BEGIN KEY-----' }))).toBe('serviceAccountRef');
  });
  it('a credential reference must be a NAME: a pasted secret is not accepted', () => {
    expect(bad(() => validateAppleConfig({ ...apple, certificateRef: 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA' + 'x'.repeat(40) }))).toBe('certificateRef');
  });
});

describe('prepared payloads', () => {
  it('Apple: store card with points, QR token and rgb colours, marked unsigned', () => {
    const p = prepareApplePass(pass, apple);
    expect(p.signing).toEqual({ status: 'unsigned', credentialRef: 'APPLE_PASS_CERT_REF' });
    expect(p.payload).toMatchObject({ formatVersion: 1, serialNumber: 'acct_000001', backgroundColor: 'rgb(17, 34, 51)', foregroundColor: 'rgb(255, 255, 255)', barcodes: [{ format: 'PKBarcodeFormatQR', message: 'tok_0123456789abcdef' }] });
    expect(p.payload).not.toHaveProperty('voided');
  });
  it('Google: generic object with issuer-scoped ids and QR token', () => {
    const p = prepareGoogleObject(pass, google);
    expect(p.payload).toMatchObject({ id: '3388000000012345678.acct_000001', classId: '3388000000012345678.loyalty_v1', state: 'ACTIVE', barcode: { type: 'QR_CODE', value: 'tok_0123456789abcdef' } });
  });
  it('revocation voids / deactivates', () => {
    expect(prepareAppleRevocation(pass, apple).payload).toMatchObject({ voided: true });
    expect(prepareGoogleRevocation(pass, google).payload).toMatchObject({ state: 'INACTIVE' });
  });
  it('update = prepare again from the new descriptor (balance changes flow through)', () => {
    const next = buildWalletPass({ ...{ serial: 'acct_000001', businessName: 'Brew Club', programmeName: 'Coffee stamps', holderDisplayName: 'Sam', points: 130, backgroundColor: '#112233', textColor: '#ffffff', barcodeToken: 'tok_0123456789abcdef' } });
    expect((prepareApplePass(next, apple).payload.storeCard as { primaryFields: { value: number }[] }).primaryFields[0]!.value).toBe(130);
  });
  it('credential isolation: the reference name never appears in the payload; no contact data either', () => {
    for (const p of [prepareApplePass(pass, apple), prepareGoogleObject(pass, google)]) {
      const text = JSON.stringify(p.payload);
      expect(text).not.toContain('APPLE_PASS_CERT_REF');
      expect(text).not.toContain('GOOGLE_WALLET_SA_REF');
      expect(text).not.toMatch(/phone|email|address/i);
    }
  });
});

describe('synthetic signing and providers', () => {
  it('signs only synthetically, deterministically, with an unmistakable marker', async () => {
    const s = new SyntheticPassSigner();
    const a = await s.sign(prepareApplePass(pass, apple));
    expect(a).toEqual(await s.sign(prepareApplePass(pass, apple)));
    expect(a.synthetic).toBe(true);
    expect(a.signature.startsWith('synthetic-unsigned:')).toBe(true);
  });
  it('providers record through the real seams, refuse bad configuration up front, and revoke', async () => {
    const a = new SyntheticAppleWalletProvider(apple);
    const g = new SyntheticGoogleWalletProvider(google);
    expect(await a.publish(pass)).toEqual({ location: 'synthetic://apple-wallet/acct_000001' });
    expect(await g.publish(pass)).toEqual({ location: 'synthetic://google-wallet/acct_000001' });
    expect(a.issued.get('acct_000001')!.signature).toMatch(/^synthetic-unsigned:/);
    expect(await a.revoke('acct_000001')).toBe(true);
    expect(await a.revoke('acct_000001')).toBe(false);
    expect(() => new SyntheticAppleWalletProvider({ ...apple, teamIdentifier: 'x' })).toThrow(WalletConfigError);
  });
});
