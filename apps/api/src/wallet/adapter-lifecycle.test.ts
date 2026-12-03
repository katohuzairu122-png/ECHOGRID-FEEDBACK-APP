import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { availableWalletProviders, changedFields, payloadFingerprint, prepareAppleManifest, prepareApplePassUpdate, prepareGoogleLoyaltyClass, prepareGoogleObjectPatch, WALLET_PROVIDER_PRIORITY } from './adapter-lifecycle';
import { prepareApplePass, WalletConfigError, type AppleWalletConfig, type GoogleWalletConfig } from './provider-adapters';
import { buildWalletPass, type WalletPassInput } from './wallet-pass';

const base: WalletPassInput = { serial: 'acct_000001', businessName: 'Brew Club', programmeName: 'Coffee stamps', holderDisplayName: 'Sam', tierName: 'Gold', points: 120, balanceText: '12.500', backgroundColor: '#112233', textColor: '#ffffff', barcodeToken: 'tok_0123456789abcdef', termsText: 'One per visit.' };
const pass = (o: Partial<WalletPassInput> = {}) => buildWalletPass({ ...base, ...o });
const apple: AppleWalletConfig = { passTypeIdentifier: 'pass.example.test.loyalty', teamIdentifier: 'ABCDE12345', certificateRef: 'APPLE_PASS_CERT_REF' };
const google: GoogleWalletConfig = { issuerId: '3388000000012345678', classSuffix: 'loyalty_v1', serviceAccountRef: 'GOOGLE_WALLET_SA_REF' };
const field = (fn: () => unknown): string => { try { fn(); return 'ok'; } catch (e) { return e instanceof WalletConfigError ? e.field : 'other'; } };

describe('CCP-OD-03 native-first provider priority', () => {
  it('the native Tentaship wallet is first and always available; Apple and Google are off by default', () => {
    expect(WALLET_PROVIDER_PRIORITY).toEqual(['tentaship_native', 'apple', 'google']);
    expect(availableWalletProviders()).toEqual(['tentaship_native']);
    expect(availableWalletProviders({ apple: false, google: false })).toEqual(['tentaship_native']);
  });
  it('an external provider appears only when its live activation is explicitly approved, and never ahead of native', () => {
    expect(availableWalletProviders({ google: true })).toEqual(['tentaship_native', 'google']);
    expect(availableWalletProviders({ apple: true, google: true })).toEqual(['tentaship_native', 'apple', 'google']);
    expect(availableWalletProviders({ apple: 'yes' as unknown as boolean })).toEqual(['tentaship_native']);
  });
});

describe('CCP-OD-03 pass updates', () => {
  it('detects exactly what changed and refuses identity changes', () => {
    expect(changedFields(pass(), pass())).toEqual([]);
    expect(changedFields(pass(), pass({ points: 150 }))).toEqual(['points']);
    expect(changedFields(pass(), pass({ tierName: 'Platinum', balanceText: '1.000' }))).toEqual(['tier', 'balance']);
    expect(changedFields(pass(), pass({ holderDisplayName: 'Alex', termsText: 'New.', backgroundColor: '#000000' }))).toEqual(['holder', 'terms', 'colors']);
    expect(field(() => changedFields(pass(), pass({ serial: 'acct_000002' })))).toBe('serial');
    expect(field(() => changedFields(pass(), pass({ barcodeToken: 'tok_ffffffffffffffff' })))).toBe('identity');
    expect(field(() => changedFields(pass(), pass({ businessName: 'Other' })))).toBe('identity');
  });
  it('Google patches only the changed fields and sends nothing when unchanged', () => {
    const none = prepareGoogleObjectPatch(pass(), pass(), google);
    expect(none).toMatchObject({ noChange: true, updateMask: [], payload: {} });
    const p = prepareGoogleObjectPatch(pass(), pass({ points: 150 }), google);
    expect(p.updateMask).toEqual(['textModulesData']);
    expect(Object.keys(p.payload)).toEqual(['textModulesData']);
    expect(p.id).toBe('3388000000012345678.acct_000001');
    expect(JSON.stringify(p.payload)).toContain('150');
    expect(JSON.stringify(p)).not.toContain('barcode');
  });
  it('a patch never leaks the credential reference into its payload', () => {
    const p = prepareGoogleObjectPatch(pass(), pass({ points: 1, holderDisplayName: 'Z' }), google);
    expect(JSON.stringify(p.payload)).not.toContain('GOOGLE_WALLET_SA_REF');
    expect(p.signing).toEqual({ status: 'unsigned', credentialRef: 'GOOGLE_WALLET_SA_REF' });
  });
  it('Apple re-prepares the whole pass, only when something changed, and stays unsigned', () => {
    expect(prepareApplePassUpdate(pass(), pass(), apple).noChange).toBe(true);
    const u = prepareApplePassUpdate(pass(), pass({ points: 150 }), apple);
    expect(u).toMatchObject({ noChange: false, changed: ['points'] });
    expect(u.pass.signing.status).toBe('unsigned');
    expect(u.pass).toEqual(prepareApplePass(pass({ points: 150 }), apple));
    expect(JSON.stringify(u.pass.payload)).not.toContain('APPLE_PASS_CERT_REF');
  });
});

describe('CCP-OD-03 Google class and Apple manifest', () => {
  const cls = { programmeName: 'Coffee stamps', issuerName: 'Brew Club', backgroundColor: '#112233', logoUrl: 'https://cdn.example.test/logo.png' };
  it('prepares a class and submits nothing for review', () => {
    const c = prepareGoogleLoyaltyClass(google, cls);
    expect(c.payload).toMatchObject({ id: '3388000000012345678.loyalty_v1', programName: 'Coffee stamps', reviewStatus: 'UNDER_REVIEW' });
    expect(JSON.stringify(c)).not.toContain('GOOGLE_WALLET_SA_REF');
  });
  it('refuses a non-https or malformed logo, bad colour and unbounded text', () => {
    expect(field(() => prepareGoogleLoyaltyClass(google, { ...cls, logoUrl: 'http://x.test/a.png' }))).toBe('logoUrl');
    expect(field(() => prepareGoogleLoyaltyClass(google, { ...cls, logoUrl: 'javascript:alert(1)' }))).toBe('logoUrl');
    expect(field(() => prepareGoogleLoyaltyClass(google, { ...cls, backgroundColor: 'red' }))).toBe('backgroundColor');
    expect(field(() => prepareGoogleLoyaltyClass(google, { ...cls, programmeName: 'x'.repeat(41) }))).toBe('programmeName');
    expect(field(() => prepareGoogleLoyaltyClass(google, { ...cls, issuerName: ' ' }))).toBe('issuerName');
    expect(field(() => prepareGoogleLoyaltyClass({ ...google, issuerId: 'bad' }, cls))).toBe('issuerId');
  });
  it('manifest lists a SHA-1 per file (known vector) and requires pass.json', async () => {
    const enc = new TextEncoder();
    const m = await prepareAppleManifest({ 'pass.json': enc.encode('abc'), 'icon.png': enc.encode('') });
    expect(m['pass.json']).toBe('a9993e364706816aba3e25717850c26c9cd0d89d');
    expect(m['icon.png']).toBe('da39a3ee5e6b4b0d3255bfef95601890afd80709');
    expect(Object.keys(m)).toEqual(['icon.png', 'pass.json']);
    expect(field(() => { throw new WalletConfigError('x'); })).toBe('x');
    await expect(prepareAppleManifest({ 'icon.png': enc.encode('a') })).rejects.toMatchObject({ field: 'pass.json' });
  });
  it('manifest refuses path traversal, absolute paths and self-referencing files', async () => {
    const f = new TextEncoder().encode('x');
    for (const bad of ['../evil', '/etc/passwd', 'a/../../b', 'manifest.json', 'signature', 'a\\b', 'a\u0000b']) await expect(prepareAppleManifest({ 'pass.json': f, [bad]: f })).rejects.toMatchObject({ field: 'path' });
  });
  it('fingerprints the payload deterministically without exposing it', async () => {
    const a = prepareApplePass(pass(), apple);
    expect(await payloadFingerprint(a)).toBe(await payloadFingerprint(prepareApplePass(pass(), apple)));
    expect(await payloadFingerprint(a)).not.toBe(await payloadFingerprint(prepareApplePass(pass({ points: 1 }), apple)));
    expect(await payloadFingerprint(a)).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe('CCP-OD-03 no live provider', () => {
  it('the wallet module makes no network call and holds no secret material', () => {
    for (const f of ['adapter-lifecycle.ts', 'provider-adapters.ts', 'wallet-pass.ts']) {
      const src = readFileSync(`${process.cwd()}/src/wallet/${f}`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      expect(src).not.toMatch(/\bfetch\(|XMLHttpRequest|googleapis|apple\.com\/|BEGIN (PRIVATE|CERTIFICATE)/);
    }
  });
});
